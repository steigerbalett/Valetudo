const MicroFrontend = require("./MicroFrontend");
const TfLiteModel = require("./TfLiteModel");

/**
 * How many inferences to ignore after a reset, so that there is no detection based on just parts of a word
 */
const WARM_UP_INFERENCES = 25;

/**
 * @typedef {object} WakeWordDefinition
 * @property {string} id
 * @property {string} wakeWord
 * @property {Array<string>} trainedLanguages
 * @property {number} probabilityCutoff
 * @property {number} slidingWindowSize
 */

/**
 * Detects a single wake word using a model for microWakeWord
 *
 * @see https://github.com/kahrendt/microWakeWord
 */
class WakeWordDetector {
    /**
     * @param {object} options
     * @param {WakeWordDefinition} options.definition
     * @param {Buffer} options.model
     */
    constructor(options) {
        this.definition = options.definition;
        this.model = new TfLiteModel(options.model);

        if (this.model.input.data.length % MicroFrontend.CHANNELS !== 0) {
            throw new Error("Unexpected input size of the model");
        }

        this.features = new Float32Array(this.model.input.data.length);
        this.probabilities = new Float32Array(this.definition.slidingWindowSize);

        this.reset();
    }

    /**
     * @public
     */
    reset() {
        this.model.reset();
        this.featuresUsed = 0;
        this.inferences = 0;
        this.probabilities.fill(0);
        this.probability = 0;
    }

    /**
     * @public
     * @param {Float32Array} features
     * @returns {boolean} true if the wake word was just detected
     */
    process(features) {
        this.features.set(features, this.featuresUsed);
        this.featuresUsed += features.length;

        if (this.featuresUsed < this.features.length) {
            return false;
        }

        this.featuresUsed = 0;
        this.probabilities[this.inferences % this.probabilities.length] = this.model.predict(this.features);
        this.inferences++;

        this.probability = this.probabilities.reduce((a, b) => {
            return a + b;
        }, 0) / this.probabilities.length;

        return this.inferences > WARM_UP_INFERENCES && this.probability > this.definition.probabilityCutoff;
    }

    /**
     * @public
     * @param {string} id
     * @param {any} manifest The .json file that comes with each model
     * @returns {WakeWordDefinition}
     */
    static PARSE_MANIFEST(id, manifest) {
        const cutoff = manifest?.micro?.probability_cutoff;
        const windowSize = manifest?.micro?.sliding_window_size;

        if (
            manifest?.type !== "micro" || typeof manifest.wake_word !== "string" ||
            !(cutoff > 0 && cutoff <= 1) || !Number.isInteger(windowSize) || windowSize < 1 || windowSize > 1000
        ) {
            throw new Error("Invalid wake word manifest");
        }

        return {
            id: id,
            wakeWord: manifest.wake_word,
            trainedLanguages: Array.isArray(manifest.trained_languages) ? manifest.trained_languages : [],
            probabilityCutoff: cutoff,
            slidingWindowSize: windowSize
        };
    }
}

module.exports = WakeWordDetector;
