const FlatBufferTable = require("./FlatBufferTable");

const TENSOR_TYPE = Object.freeze({
    INT32: 2,
    UINT8: 3,
    INT8: 9,
    RESOURCE: 13
});

const PADDING_VALID = 1;
const ACTIVATION = Object.freeze({
    NONE: 0,
    RELU: 1,
    RELU6: 3
});

/**
 * @typedef {object} Tensor
 * @property {Array<number>} shape
 * @property {number} type
 * @property {Array<number>} scales
 * @property {number} scale
 * @property {number} zeroPoint
 * @property {Int8Array|Uint8Array|Int32Array} data
 * @property {boolean} isConstant
 * @property {string} [variable] Only for handles of variables
 */

/**
 * @typedef {object} Operator
 * @property {Array<Tensor>} inputs
 * @property {Array<Tensor>} outputs
 * @property {Array<number>} outputIndices
 * @property {FlatBufferTable} options
 */

/**
 * Rounds and clamps to the value range of a quantized tensor, including the one of an activation function
 *
 * @param {Tensor} output
 * @param {number} activation
 * @returns {(value: number) => number}
 */
function getQuantizer(output, activation) {
    const [typeMin, typeMax] = output.type === TENSOR_TYPE.UINT8 ? [0, 255] : [-128, 127];
    const zeroPoint = output.zeroPoint;
    let min = typeMin;
    let max = typeMax;

    switch (activation) {
        case ACTIVATION.NONE:
            break;
        case ACTIVATION.RELU:
            min = Math.max(typeMin, zeroPoint);
            break;
        case ACTIVATION.RELU6:
            min = Math.max(typeMin, zeroPoint);
            max = Math.min(typeMax, zeroPoint + Math.round(6 / output.scale));
            break;
        default:
            throw new Error(`Unsupported activation function ${activation}`);
    }

    return (value) => {
        const rounded = Math.round(value) + zeroPoint;

        return rounded < min ? min : (rounded > max ? max : rounded);
    };
}

/**
 * @param {Array<number>} shape
 * @returns {number}
 */
function getSize(shape) {
    return shape.reduce((a, b) => {
        return a * b;
    }, 1);
}

/**
 * @param {Operator} operator
 * @param {boolean} isDepthwise
 * @returns {() => void}
 */
function prepareConvolution(operator, isDepthwise) {
    const [input, filter, bias] = operator.inputs;
    const [output] = operator.outputs;
    const options = operator.options;

    const strideWidth = options.int32(1, 1);
    const strideHeight = options.int32(2, 1);
    const activation = options.int8(isDepthwise ? 4 : 3);
    const dilationWidth = options.int32(isDepthwise ? 5 : 4, 1);
    const dilationHeight = options.int32(isDepthwise ? 6 : 5, 1);

    const [, inputHeight, inputWidth, inputChannels] = input.shape;
    const [, filterHeight, filterWidth] = filter.shape;
    const [, outputHeight, outputWidth, outputChannels] = output.shape;

    const needsNoPadding = (
        outputHeight === Math.ceil((inputHeight - (filterHeight - 1) * dilationHeight) / strideHeight) &&
        outputWidth === Math.ceil((inputWidth - (filterWidth - 1) * dilationWidth) / strideWidth)
    );
    if (options.int8(0) !== PADDING_VALID && !needsNoPadding) {
        throw new Error("Convolutions with padding are not supported");
    }
    if (isDepthwise && options.int32(3) !== 1) {
        throw new Error("Depthwise convolutions with a depth multiplier are not supported");
    }

    const quantize = getQuantizer(output, activation);
    const multipliers = Float64Array.from({length: outputChannels}, (_, i) => {
        return input.scale * (filter.scales[i] ?? filter.scales[0]) / output.scale;
    });

    return () => {
        const inputData = input.data;
        const filterData = filter.data;
        const inputOffset = input.zeroPoint;
        let outputPosition = 0;

        for (let y = 0; y < outputHeight; y++) {
            for (let x = 0; x < outputWidth; x++) {
                for (let channel = 0; channel < outputChannels; channel++) {
                    let sum = bias ? bias.data[channel] : 0;

                    for (let filterY = 0; filterY < filterHeight; filterY++) {
                        const inputRow = (y * strideHeight + filterY * dilationHeight) * inputWidth;

                        for (let filterX = 0; filterX < filterWidth; filterX++) {
                            const inputPosition = (inputRow + x * strideWidth + filterX * dilationWidth) * inputChannels;
                            const filterPosition = filterY * filterWidth + filterX;

                            if (isDepthwise) {
                                sum += (inputData[inputPosition + channel] - inputOffset) * filterData[filterPosition * outputChannels + channel];
                            } else {
                                const start = (channel * filterHeight * filterWidth + filterPosition) * inputChannels;

                                for (let i = 0; i < inputChannels; i++) {
                                    sum += (inputData[inputPosition + i] - inputOffset) * filterData[start + i];
                                }
                            }
                        }
                    }

                    output.data[outputPosition++] = quantize(sum * multipliers[channel]);
                }
            }
        }
    };
}

/**
 * @param {Operator} operator
 * @param {(a: number, b: number) => number} calculate
 * @returns {() => void}
 */
function prepareElementwise(operator, calculate) {
    const [a, b] = operator.inputs;
    const [output] = operator.outputs;
    const quantize = getQuantizer(output, operator.options?.int8(0) ?? ACTIVATION.NONE);
    const size = getSize(output.shape);

    // Only broadcasting along the last dimensions, which is a simple repetition
    if (size % getSize(a.shape) !== 0 || size % getSize(b.shape) !== 0) {
        throw new Error("Unsupported broadcasting");
    }

    return () => {
        for (let i = 0; i < size; i++) {
            output.data[i] = quantize(calculate(
                (a.data[i % a.data.length] - a.zeroPoint) * a.scale,
                (b.data[i % b.data.length] - b.zeroPoint) * b.scale
            ) / output.scale);
        }
    };
}

/**
 * Everything that is used by the models for microWakeWord.
 * Each of these returns a function that does the actual work, so that everything else only needs to be done once
 *
 * @type {Object<number, (operator: Operator, model: TfLiteModel) => (() => void)>}
 */
const OPERATORS = {
    0: (operator) => { // ADD
        return prepareElementwise(operator, (a, b) => {
            return a + b;
        });
    },
    2: (operator) => { // CONCATENATION
        const [output] = operator.outputs;
        const axis = (operator.options.int32(0) + output.shape.length) % output.shape.length;
        const blockCount = getSize(output.shape.slice(0, axis));

        operator.inputs.forEach(input => {
            if (input.scale !== output.scale || input.zeroPoint !== output.zeroPoint) {
                throw new Error("Concatenations of differently quantized tensors are not supported");
            }
        });

        return () => {
            let position = 0;

            for (let block = 0; block < blockCount; block++) {
                for (const input of operator.inputs) {
                    const blockSize = input.data.length / blockCount;

                    output.data.set(input.data.subarray(block * blockSize, (block + 1) * blockSize), position);
                    position += blockSize;
                }
            }
        };
    },
    3: (operator) => { // CONV_2D
        return prepareConvolution(operator, false);
    },
    4: (operator) => { // DEPTHWISE_CONV_2D
        return prepareConvolution(operator, true);
    },
    9: (operator) => { // FULLY_CONNECTED
        const [input, weights, bias] = operator.inputs;
        const [output] = operator.outputs;
        const [units, size] = weights.shape;
        const quantize = getQuantizer(output, operator.options?.int8(0) ?? ACTIVATION.NONE);

        return () => {
            for (let unit = 0; unit < units; unit++) {
                let sum = bias ? bias.data[unit] : 0;

                for (let i = 0; i < size; i++) {
                    sum += (input.data[i] - input.zeroPoint) * (weights.data[unit * size + i] - weights.zeroPoint);
                }

                output.data[unit] = quantize(sum * input.scale * (weights.scales[unit] ?? weights.scale) / output.scale);
            }
        };
    },
    14: (operator) => { // LOGISTIC
        const [input] = operator.inputs;
        const [output] = operator.outputs;
        const quantize = getQuantizer(output, ACTIVATION.NONE);

        return () => {
            for (let i = 0; i < output.data.length; i++) {
                output.data[i] = quantize(1 / (1 + Math.exp((input.zeroPoint - input.data[i]) * input.scale)) / output.scale);
            }
        };
    },
    18: (operator) => { // MUL
        return prepareElementwise(operator, (a, b) => {
            return a * b;
        });
    },
    22: (operator) => { // RESHAPE
        return () => {
            operator.outputs[0].data.set(operator.inputs[0].data);
        };
    },
    45: (operator) => { // STRIDED_SLICE
        const [input, begin, end, strides] = operator.inputs;
        const [output] = operator.outputs;
        const beginMask = operator.options?.int32(0) ?? 0;
        const endMask = operator.options?.int32(1) ?? 0;

        if ([2, 3, 4].some(mask => {
            return (operator.options?.int32(mask) ?? 0) !== 0;
        }) || !begin.isConstant || !end.isConstant || !strides.isConstant || strides.data.some(stride => {
            return stride !== 1;
        })) {
            throw new Error("Unsupported kind of slice");
        }

        // As none of this can change, the positions of all elements can be determined in advance
        let positions = [0];
        input.shape.forEach((size, dimension) => {
            const clamp = (value) => {
                return Math.max(0, Math.min(size, value < 0 ? value + size : value));
            };
            const from = beginMask & (1 << dimension) ? 0 : clamp(begin.data[dimension]);
            const to = endMask & (1 << dimension) ? size : clamp(end.data[dimension]);

            positions = positions.flatMap(position => {
                return Array.from({length: Math.max(0, to - from)}, (_, i) => {
                    return position * size + from + i;
                });
            });
        });

        if (positions.length !== output.data.length) {
            throw new Error("Unexpected size of a slice");
        }

        const indices = Uint32Array.from(positions);

        return () => {
            for (let i = 0; i < indices.length; i++) {
                output.data[i] = input.data[indices[i]];
            }
        };
    },
    102: (operator) => { // SPLIT_V
        const [input, , axisTensor] = operator.inputs;
        const axis = (axisTensor.data[0] + input.shape.length) % input.shape.length;
        const blockCount = getSize(input.shape.slice(0, axis));

        return () => {
            let position = 0;

            for (let block = 0; block < blockCount; block++) {
                for (const output of operator.outputs) {
                    const blockSize = output.data.length / blockCount;

                    output.data.set(input.data.subarray(position, position + blockSize), block * blockSize);
                    position += blockSize;
                }
            }
        };
    },
    114: (operator) => { // QUANTIZE
        const [input] = operator.inputs;
        const [output] = operator.outputs;
        const quantize = getQuantizer(output, ACTIVATION.NONE);

        return () => {
            for (let i = 0; i < output.data.length; i++) {
                output.data[i] = quantize((input.data[i] - input.zeroPoint) * input.scale / output.scale);
            }
        };
    },
    129: (operator, model) => { // CALL_ONCE
        model.initialize = model.prepareSubgraph(operator.options.int32(0)).run;

        return () => {
            /* intentional. Done by reset() */
        };
    },
    142: (operator, model) => { // VAR_HANDLE
        operator.outputs[0].variable = `${operator.options.bytes(0)}/${operator.options.bytes(1)}`;

        return () => {
            /* intentional */
        };
    },
    143: (operator, model) => { // READ_VARIABLE
        const [output] = operator.outputs;
        const variable = model.getVariable(operator.inputs[0].variable, output.data.length);

        return () => {
            output.data.set(variable);
        };
    },
    144: (operator, model) => { // ASSIGN_VARIABLE
        const [handle, value] = operator.inputs;
        const variable = model.getVariable(handle.variable, value.data.length);

        return () => {
            variable.set(value.data);
        };
    }
};

/**
 * Runs the small, quantized, streaming TensorFlow Lite models that are used for microWakeWord.
 * This is not a general-purpose TensorFlow Lite runtime
 */
class TfLiteModel {
    /**
     * @param {Buffer} file
     */
    constructor(file) {
        if (file.length < 8 || file.toString("latin1", 4, 8) !== "TFL3") {
            throw new Error("Not a TensorFlow Lite model");
        }

        this.root = new FlatBufferTable(file, file.readUInt32LE(0));
        this.operatorCodes = this.root.tables(1).map(code => {
            return Math.max(code.int8(0), code.int32(3));
        });
        this.buffers = this.root.tables(4);

        /** @type {Map<string, Int8Array>} */
        this.variables = new Map();
        this.initialize = () => {
            /* intentional */
        };

        const main = this.prepareSubgraph(0);

        this.run = main.run;
        this.input = main.inputs[0];
        this.output = main.outputs[0];

        if (this.input?.type !== TENSOR_TYPE.INT8 || ![TENSOR_TYPE.INT8, TENSOR_TYPE.UINT8].includes(this.output?.type)) {
            throw new Error("Unsupported input or output of the model");
        }

        this.reset();
    }

    /**
     * Forgets everything it has heard so far
     *
     * @public
     */
    reset() {
        this.initialize();
    }

    /**
     * @public
     * @param {Float32Array} values
     * @returns {number}
     */
    predict(values) {
        const quantize = getQuantizer(this.input, ACTIVATION.NONE);

        for (let i = 0; i < this.input.data.length; i++) {
            this.input.data[i] = quantize(values[i] / this.input.scale);
        }

        this.run();

        return (this.output.data[0] - this.output.zeroPoint) * this.output.scale;
    }

    /**
     * @param {string} name
     * @param {number} size
     * @returns {Int8Array}
     */
    getVariable(name, size) {
        let variable = this.variables.get(name);

        if (variable === undefined) {
            variable = new Int8Array(size);
            this.variables.set(name, variable);
        }

        if (variable.length !== size) {
            throw new Error("Unexpected size of a variable");
        }

        return variable;
    }

    /**
     * @param {number} index
     * @returns {{run: () => void, inputs: Array<Tensor>, outputs: Array<Tensor>}}
     */
    prepareSubgraph(index) {
        const subgraph = this.root.tables(2)[index];
        const tensors = subgraph.tables(0).map(tensor => {
            return this.prepareTensor(tensor);
        });
        const getTensors = (indices) => {
            return indices.map(i => {
                return tensors[i];
            });
        };

        const steps = subgraph.tables(3).map(operator => {
            const code = this.operatorCodes[operator.int32(0)];

            if (!OPERATORS[code]) {
                throw new Error(`Unsupported operator ${code}`);
            }

            return OPERATORS[code]({
                inputs: getTensors(operator.int32s(1)),
                outputs: getTensors(operator.int32s(2)),
                outputIndices: operator.int32s(2),
                options: operator.table(4)
            }, this);
        });

        return {
            inputs: getTensors(subgraph.int32s(1)),
            outputs: getTensors(subgraph.int32s(2)),
            run: () => {
                for (const step of steps) {
                    step();
                }
            }
        };
    }

    /**
     * @private
     * @param {FlatBufferTable} table
     * @returns {Tensor}
     */
    prepareTensor(table) {
        const shape = table.int32s(0);
        const type = table.int8(1);
        const quantization = table.table(4);
        const content = this.buffers[table.int32(2)].bytes(0);
        const size = getSize(shape);

        const scales = quantization?.vector(2, 4, (position) => {
            return quantization.buffer.readFloatLE(position);
        }) ?? [];
        const zeroPoints = quantization?.vector(3, 8, (position) => {
            return Number(quantization.buffer.readBigInt64LE(position));
        }) ?? [];

        let data;
        switch (type) {
            case TENSOR_TYPE.INT8:
                data = new Int8Array(size);
                break;
            case TENSOR_TYPE.UINT8:
                data = new Uint8Array(size);
                break;
            case TENSOR_TYPE.INT32:
                data = new Int32Array(size);
                break;
            case TENSOR_TYPE.RESOURCE:
                data = new Int32Array(0);
                break;
            default:
                throw new Error(`Unsupported tensor type ${type}`);
        }

        if (content.length > 0) {
            if (content.length !== data.byteLength) {
                throw new Error("Unexpected size of a tensor");
            }

            // Copied, as the contents of the file don't have to be aligned
            new Uint8Array(data.buffer).set(content);
        }

        return {
            shape: shape,
            type: type,
            scales: scales,
            scale: scales[0] ?? 1,
            zeroPoint: zeroPoints[0] ?? 0,
            data: data,
            isConstant: content.length > 0
        };
    }
}

module.exports = TfLiteModel;
