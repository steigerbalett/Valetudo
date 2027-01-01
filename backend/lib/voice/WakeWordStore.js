const axios = require("axios").default;
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const WakeWordDetector = require("./WakeWordDetector");

const DOWNLOAD_TIMEOUT = 20 * 1000;
const MAX_MODEL_SIZE = 1024 * 1024;
const MAX_MANIFEST_SIZE = 64 * 1024;

/**
 * @typedef {object} AvailableWakeWord
 * @property {string} id
 * @property {string} wakeWord
 * @property {Array<string>} trainedLanguages
 * @property {() => Promise<{definition: import("./WakeWordDetector").WakeWordDefinition, model: Buffer}>} load
 */

/**
 * @param {string} file
 * @returns {Buffer}
 */
function readBuiltInFile(file) {
    return fs.readFileSync(path.join(__dirname, "wake_words", file));
}

/**
 * @param {string} id
 * @returns {{definition: import("./WakeWordDetector").WakeWordDefinition, model: Buffer}}
 */
function readBuiltInWakeWord(id) {
    return {
        definition: WakeWordDetector.PARSE_MANIFEST(id, JSON.parse(readBuiltInFile(`${id}.json`).toString())),
        model: readBuiltInFile(`${id}.tflite`)
    };
}

/**
 * Knows the built-in wake words, and the ones provided by Home Assistant (custom_wake_words)
 */
class WakeWordStore {
    /**
     * @param {object} options
     * @param {{httpAgent: import("http").Agent, httpsAgent: import("https").Agent}} [options.httpAgents]
     * @param {(level: string, message: string) => void} options.log
     */
    constructor(options) {
        this.httpAgents = options.httpAgents;
        this.log = options.log;

        /** @type {Map<string, AvailableWakeWord>} */
        this.builtIn = new Map(BUILT_IN_WAKE_WORDS.map(id => {
            const {definition} = readBuiltInWakeWord(id);

            return [id, {
                id: id,
                wakeWord: definition.wakeWord,
                trainedLanguages: definition.trainedLanguages,
                load: async () => {
                    return readBuiltInWakeWord(id);
                }
            }];
        }));
        /** @type {Map<string, AvailableWakeWord>} */
        this.external = new Map();
    }

    /**
     * @public
     * @returns {Array<AvailableWakeWord>}
     */
    getAvailable() {
        return [...this.builtIn.values(), ...this.external.values()];
    }

    /**
     * @public
     * @param {Array<any>} wakeWords As defined for VoiceAssistantExternalWakeWord
     */
    setExternal(wakeWords) {
        const previous = this.external;

        this.external = new Map(wakeWords.filter(wakeWord => {
            return wakeWord.model_type === "micro" && wakeWord.id && wakeWord.wake_word && wakeWord.url && !this.builtIn.has(wakeWord.id);
        }).map(wakeWord => {
            const key = `${wakeWord.url} ${wakeWord.model_hash}`;
            const known = previous.get(wakeWord.id);

            //@ts-ignore
            if (known?.key === key) {
                return [wakeWord.id, known]; // and possibly already downloaded
            }

            let download;

            return [wakeWord.id, {
                key: key,
                id: wakeWord.id,
                wakeWord: wakeWord.wake_word,
                trainedLanguages: wakeWord.trained_languages ?? [],
                load: () => {
                    download ??= this.download(wakeWord).catch(err => {
                        download = undefined;

                        throw err;
                    });

                    return download;
                }
            }];
        }));
    }

    /**
     * @public
     * @param {string} id
     * @returns {Promise<WakeWordDetector>}
     */
    async createDetector(id) {
        const wakeWord = this.builtIn.get(id) ?? this.external.get(id);

        if (wakeWord === undefined) {
            throw new Error("Unknown wake word");
        }

        return new WakeWordDetector(await wakeWord.load());
    }

    /**
     * @public
     * @returns {WakeWordDetector}
     */
    static CREATE_STOP_WORD_DETECTOR() {
        return new WakeWordDetector(readBuiltInWakeWord(STOP_WORD));
    }

    /**
     * @private
     * @param {any} wakeWord
     * @returns {Promise<{definition: import("./WakeWordDetector").WakeWordDefinition, model: Buffer}>}
     */
    async download(wakeWord) {
        this.log("info", `Downloading the wake word ${wakeWord.wake_word}`);

        const get = async (url, maxSize) => {
            const response = await axios.get(url, {
                responseType: "arraybuffer",
                timeout: DOWNLOAD_TIMEOUT,
                maxContentLength: maxSize,
                proxy: false,
                ...this.httpAgents
            });

            return Buffer.from(response.data);
        };

        const manifest = JSON.parse((await get(wakeWord.url, MAX_MANIFEST_SIZE)).toString());
        const definition = WakeWordDetector.PARSE_MANIFEST(wakeWord.id, manifest);
        const model = await get(new URL(manifest.model, wakeWord.url).toString(), MAX_MODEL_SIZE);

        if (wakeWord.model_hash && crypto.createHash("sha256").update(model).digest("hex") !== wakeWord.model_hash.toLowerCase()) {
            throw new Error("The checksum of the model doesn't match");
        }

        return {
            definition: definition,
            model: model
        };
    }
}

const BUILT_IN_WAKE_WORDS = Object.freeze(["okay_nabu", "hey_jarvis", "hey_mycroft", "alexa"]);
const STOP_WORD = "stop";

module.exports = WakeWordStore;
