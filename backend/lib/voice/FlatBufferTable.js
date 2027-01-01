/**
 * Just enough of a FlatBuffers reader to get to the contents of a .tflite file
 */
class FlatBufferTable {
    /**
     * @param {Buffer} buffer
     * @param {number} position
     */
    constructor(buffer, position) {
        this.buffer = buffer;
        this.position = position;
        this.vtable = position - buffer.readInt32LE(position);
        this.vtableSize = buffer.readUInt16LE(this.vtable);
    }

    /**
     * @param {number} index
     * @returns {number} 0 if the field isn't set
     */
    field(index) {
        const offset = 4 + index * 2;
        const value = offset < this.vtableSize ? this.buffer.readUInt16LE(this.vtable + offset) : 0;

        return value === 0 ? 0 : this.position + value;
    }

    /**
     * @param {number} index
     * @param {number} [defaultValue]
     * @returns {number}
     */
    int32(index, defaultValue) {
        const position = this.field(index);

        return position === 0 ? defaultValue ?? 0 : this.buffer.readInt32LE(position);
    }

    /**
     * @param {number} index
     * @returns {number}
     */
    int8(index) {
        const position = this.field(index);

        return position === 0 ? 0 : this.buffer.readInt8(position);
    }

    /**
     * @param {number} index
     * @returns {FlatBufferTable|undefined}
     */
    table(index) {
        const position = this.field(index);

        return position === 0 ? undefined : new FlatBufferTable(this.buffer, position + this.buffer.readUInt32LE(position));
    }

    /**
     * @template T
     * @param {number} index
     * @param {number} elementSize
     * @param {(position: number) => T} read
     * @returns {Array<T>}
     */
    vector(index, elementSize, read) {
        const field = this.field(index);

        if (field === 0) {
            return [];
        }

        const position = field + this.buffer.readUInt32LE(field);

        return Array.from({length: this.buffer.readUInt32LE(position)}, (_, i) => {
            return read(position + 4 + i * elementSize);
        });
    }

    /**
     * @param {number} index
     * @returns {Array<number>}
     */
    int32s(index) {
        return this.vector(index, 4, (position) => {
            return this.buffer.readInt32LE(position);
        });
    }

    /**
     * @param {number} index
     * @returns {Array<FlatBufferTable>}
     */
    tables(index) {
        return this.vector(index, 4, (position) => {
            return new FlatBufferTable(this.buffer, position + this.buffer.readUInt32LE(position));
        });
    }

    /**
     * @param {number} index
     * @returns {Buffer}
     */
    bytes(index) {
        const field = this.field(index);

        if (field === 0) {
            return Buffer.alloc(0);
        }

        const position = field + this.buffer.readUInt32LE(field);

        return this.buffer.subarray(position + 4, position + 4 + this.buffer.readUInt32LE(position));
    }
}

module.exports = FlatBufferTable;
