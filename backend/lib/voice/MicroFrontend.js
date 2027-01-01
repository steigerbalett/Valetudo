const SAMPLE_RATE = 16000;
const WINDOW_SIZE = 480; // 30ms
const WINDOW_STEP = 160; // 10ms
const FFT_SIZE = 512;
const SPECTRUM_SIZE = FFT_SIZE / 2 + 1;

const CHANNELS = 40;
const LOWER_BAND_LIMIT = 125;
const UPPER_BAND_LIMIT = 7500;
const FILTERBANK_BITS = 12;

const SMOOTHING_BITS = 10;
const NOISE_REDUCTION_BITS = 14;
const EVEN_SMOOTHING = Math.floor(0.025 * (1 << NOISE_REDUCTION_BITS));
const ODD_SMOOTHING = Math.floor(0.06 * (1 << NOISE_REDUCTION_BITS));
const MIN_SIGNAL_REMAINING = Math.floor(0.05 * (1 << NOISE_REDUCTION_BITS));

const PCAN_STRENGTH = 0.95;
const PCAN_OFFSET = 80;
const PCAN_GAIN_BITS = 21;
const PCAN_SNR_BITS = 12;
const PCAN_OUTPUT_BITS = 6;

const LOG_SCALE_SHIFT = 6;
const CORRECTION_BITS = 3; // log2(FFT_SIZE) - FILTERBANK_BITS / 2

/** What the wake word models expect as the scale of the features */
const FEATURE_SCALE = 1 / 25.6;

/**
 * @param {number} value
 * @returns {number} The position of the most significant bit, starting at 1. 0 for 0
 */
function mostSignificantBit(value) {
    return 32 - Math.clz32(value);
}

/**
 * @param {number} frequency
 * @returns {number}
 */
function frequencyToMel(frequency) {
    return 1127 * Math.log1p(frequency / 700);
}

/**
 * Turns audio into the features that microWakeWord models are trained with.
 * These are 40 values for each 10ms
 *
 * This is a port of the microfrontend library that is part of TensorFlow Lite Micro. To get to the same results,
 * it does most things using the same integer math. Products of up to 2^53 are still exact with regular numbers
 *
 * @see https://github.com/tensorflow/tflite-micro/tree/main/tensorflow/lite/experimental/microfrontend/lib
 */
class MicroFrontend {
    constructor() {
        this.setUpWindow();
        this.setUpFFT();
        this.setUpFilterbank();
        this.setUpGainLookupTable();

        this.input = new Int16Array(WINDOW_SIZE);
        this.work = new Float64Array(CHANNELS + 1);
        this.signal = new Float64Array(CHANNELS);
        this.estimate = new Float64Array(CHANNELS);

        this.reset();
    }

    /**
     * @public
     */
    reset() {
        this.inputUsed = 0;
        this.estimate.fill(0);
    }

    /**
     * @public
     * @param {Int16Array} samples 16kHz mono
     * @param {(features: Float32Array) => void} onFeatures The array is a new one for each call
     */
    process(samples, onFeatures) {
        let position = 0;

        while (position < samples.length) {
            const count = Math.min(WINDOW_SIZE - this.inputUsed, samples.length - position);

            this.input.set(samples.subarray(position, position + count), this.inputUsed);
            this.inputUsed += count;
            position += count;

            if (this.inputUsed === WINDOW_SIZE) {
                onFeatures(this.processWindow());

                this.input.copyWithin(0, WINDOW_STEP);
                this.inputUsed = WINDOW_SIZE - WINDOW_STEP;
            }
        }
    }

    /**
     * @private
     */
    setUpWindow() {
        this.window = new Int16Array(WINDOW_SIZE);

        for (let i = 0; i < WINDOW_SIZE; i++) {
            this.window[i] = Math.floor((0.5 - 0.5 * Math.cos(2 * Math.PI / WINDOW_SIZE * (i + 0.5))) * 4096 + 0.5);
        }
    }

    /**
     * @private
     */
    setUpFFT() {
        const bits = Math.log2(FFT_SIZE);

        this.re = new Float64Array(FFT_SIZE);
        this.im = new Float64Array(FFT_SIZE);
        this.cos = new Float64Array(FFT_SIZE / 2);
        this.sin = new Float64Array(FFT_SIZE / 2);
        this.reversed = new Uint16Array(FFT_SIZE);

        for (let i = 0; i < FFT_SIZE / 2; i++) {
            this.cos[i] = Math.cos(2 * Math.PI * i / FFT_SIZE);
            this.sin[i] = Math.sin(2 * Math.PI * i / FFT_SIZE);
        }

        for (let i = 0; i < FFT_SIZE; i++) {
            let reversed = 0;

            for (let bit = 0; bit < bits; bit++) {
                reversed |= ((i >> bit) & 1) << (bits - 1 - bit);
            }

            this.reversed[i] = reversed;
        }
    }

    /**
     * @private
     */
    setUpFilterbank() {
        const melLow = frequencyToMel(LOWER_BAND_LIMIT);
        const melSpacing = (frequencyToMel(UPPER_BAND_LIMIT) - melLow) / (CHANNELS + 1);
        const hzPerBin = 0.5 * SAMPLE_RATE / (SPECTRUM_SIZE - 1);

        let bin = Math.floor(1.5 + LOWER_BAND_LIMIT / hzPerBin);

        this.filterbank = [];

        for (let channel = 0; channel <= CHANNELS; channel++) {
            const center = melLow + melSpacing * (channel + 1);
            const start = bin;
            const weights = [];
            const unweights = [];

            while (frequencyToMel(bin * hzPerBin) <= center) {
                const weight = (center - frequencyToMel(bin * hzPerBin)) / melSpacing;

                weights.push(Math.floor(weight * (1 << FILTERBANK_BITS) + 0.5));
                unweights.push(Math.floor((1 - weight) * (1 << FILTERBANK_BITS) + 0.5));
                bin++;
            }

            this.filterbank.push({start: start, weights: weights, unweights: unweights});
        }
    }

    /**
     * @private
     */
    setUpGainLookupTable() {
        const gain = (x) => {
            const value = (1 << PCAN_GAIN_BITS) * Math.pow(x / (1 << (SMOOTHING_BITS - CORRECTION_BITS)) + PCAN_OFFSET, -PCAN_STRENGTH);

            return value > 0x7FFF ? 0x7FFF : Math.floor(value + 0.5);
        };

        this.gainLookupTable = [[gain(0), 0, 0], [gain(1), 0, 0]];

        for (let interval = 2; interval <= 32; interval++) {
            const x0 = Math.pow(2, interval - 1);
            const y0 = gain(x0);
            const diff1 = gain(x0 * 1.5) - y0;
            const diff2 = gain(interval === 32 ? x0 * 2 - 1 : x0 * 2) - y0;
            const a1 = 4 * diff1 - diff2;

            this.gainLookupTable.push([y0, a1, diff2 - a1]);
        }
    }

    /**
     * @private
     * @returns {Float32Array}
     */
    processWindow() {
        const inputShift = this.calculateSpectrum();

        this.applyFilterbank(inputShift);
        this.reduceNoise();
        this.controlGain();

        return this.scaleLogarithmically();
    }

    /**
     * @private
     * @returns {number} By how many bits the input was scaled up
     */
    calculateSpectrum() {
        const re = this.re;
        const im = this.im;
        let max = 0;

        re.fill(0);
        im.fill(0);

        for (let i = 0; i < WINDOW_SIZE; i++) {
            const value = (this.input[i] * this.window[i]) >> 12;

            re[this.reversed[i]] = value;
            max = Math.max(max, Math.abs(value));
        }

        const inputShift = 15 - mostSignificantBit(max);

        for (let size = 2; size <= FFT_SIZE; size *= 2) {
            const half = size / 2;
            const step = FFT_SIZE / size;

            for (let start = 0; start < FFT_SIZE; start += size) {
                for (let i = 0; i < half; i++) {
                    const a = start + i;
                    const b = a + half;
                    const cos = this.cos[i * step];
                    const sin = this.sin[i * step];
                    const bRe = re[b] * cos + im[b] * sin;
                    const bIm = im[b] * cos - re[b] * sin;

                    re[b] = re[a] - bRe;
                    im[b] = im[a] - bIm;
                    re[a] += bRe;
                    im[a] += bIm;
                }
            }
        }

        const scale = Math.pow(2, inputShift) / FFT_SIZE;
        for (let i = 0; i < SPECTRUM_SIZE; i++) {
            const binRe = Math.round(re[i] * scale);
            const binIm = Math.round(im[i] * scale);

            // From here on, this is the energy
            re[i] = binRe * binRe + binIm * binIm;
        }

        return inputShift;
    }

    /**
     * @private
     * @param {number} inputShift
     */
    applyFilterbank(inputShift) {
        let unweighted = 0;

        for (let channel = 0; channel <= CHANNELS; channel++) {
            const {start, weights, unweights} = this.filterbank[channel];
            let weighted = unweighted;

            unweighted = 0;
            for (let i = 0; i < weights.length; i++) {
                weighted += weights[i] * this.re[start + i];
                unweighted += unweights[i] * this.re[start + i];
            }

            this.work[channel] = weighted;
        }

        const scale = Math.pow(2, inputShift);
        for (let i = 0; i < CHANNELS; i++) {
            this.signal[i] = Math.floor(Math.round(Math.sqrt(this.work[i + 1])) / scale);
        }
    }

    /**
     * @private
     */
    reduceNoise() {
        const one = 1 << NOISE_REDUCTION_BITS;

        for (let i = 0; i < CHANNELS; i++) {
            const smoothing = i % 2 === 0 ? EVEN_SMOOTHING : ODD_SMOOTHING;
            const scaledUp = this.signal[i] * (1 << SMOOTHING_BITS);

            this.estimate[i] = Math.floor((scaledUp * smoothing + this.estimate[i] * (one - smoothing)) / one);

            this.signal[i] = Math.max(
                Math.floor((scaledUp - Math.min(this.estimate[i], scaledUp)) / (1 << SMOOTHING_BITS)),
                Math.floor(this.signal[i] * MIN_SIGNAL_REMAINING / one)
            );
        }
    }

    /**
     * Per-Channel Amplitude Normalization
     *
     * @private
     */
    controlGain() {
        const snrDivisor = 1 << (PCAN_GAIN_BITS - CORRECTION_BITS - PCAN_SNR_BITS);

        for (let i = 0; i < CHANNELS; i++) {
            const snr = Math.floor(this.signal[i] * this.lookUpGain(this.estimate[i]) / snrDivisor);

            if (snr < (2 << PCAN_SNR_BITS)) {
                this.signal[i] = Math.floor(snr * snr / (1 << (2 + 2 * PCAN_SNR_BITS - PCAN_OUTPUT_BITS)));
            } else {
                this.signal[i] = Math.floor(snr / (1 << (PCAN_SNR_BITS - PCAN_OUTPUT_BITS))) - (1 << PCAN_OUTPUT_BITS);
            }
        }
    }

    /**
     * @private
     * @param {number} x
     * @returns {number}
     */
    lookUpGain(x) {
        if (x <= 1) {
            return this.gainLookupTable[x][0];
        }

        const interval = mostSignificantBit(x);
        const [y0, a1, a2] = this.gainLookupTable[interval];
        const fraction = (interval < 11 ? x << (11 - interval) : x >>> (interval - 11)) & 0x3FF;

        return y0 + ((((((a2 * fraction) >> 5) + (a1 << 5)) * fraction) + (1 << 14)) >> 15);
    }

    /**
     * @private
     * @returns {Float32Array}
     */
    scaleLogarithmically() {
        const features = new Float32Array(CHANNELS);

        for (let i = 0; i < CHANNELS; i++) {
            const value = this.signal[i] * (1 << CORRECTION_BITS);
            const logarithm = value > 1 ? Math.round(Math.log(value) * (1 << LOG_SCALE_SHIFT)) : 0;

            features[i] = Math.min(logarithm, 0xFFFF) * FEATURE_SCALE;
        }

        return features;
    }
}

MicroFrontend.CHANNELS = CHANNELS;
MicroFrontend.SAMPLE_RATE = SAMPLE_RATE;

module.exports = MicroFrontend;
