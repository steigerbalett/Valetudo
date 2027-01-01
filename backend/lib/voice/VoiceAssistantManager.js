const AudioRecorder = require("./AudioRecorder");
const childProcess = require("child_process");
const ESPHomeServer = require("./ESPHomeServer");
const Logger = require("../Logger");
const StatusStateAttribute = require("../entities/state/attributes/StatusStateAttribute");
const Tools = require("../utils/Tools");

const MIN_RESTART_DELAY = 5 * 1000;
const MAX_RESTART_DELAY = 10 * 60 * 1000;
const STABLE_RUNTIME = 10 * 60 * 1000;
const STOP_TIMEOUT = 4 * 1000;
const STATUS_TIMEOUT = 1000;
const DEFAULT_WAKE_WORD = "okay_nabu";

/**
 * Turns the robot into a voice satellite for Home Assistant
 */
class VoiceAssistantManager {
    /**
     * @param {object} options
     * @param {import("../Configuration")} options.config
     * @param {import("../core/ValetudoRobot")} options.robot
     * @param {import("../utils/ValetudoHelper")} options.valetudoHelper
     * @param {import("../NetworkAdvertisementManager")} options.networkAdvertisementManager
     */
    constructor(options) {
        this.config = options.config;
        this.robot = options.robot;
        this.valetudoHelper = options.valetudoHelper;
        this.networkAdvertisementManager = options.networkAdvertisementManager;

        /** @type {import("child_process").ChildProcess|undefined} */
        this.process = undefined;
        this.restartDelay = MIN_RESTART_DELAY;
        this.isEnabled = false;
        this.isShutdown = false;
        this.isSuspended = false;
        /** @type {Array<(status: any) => void>} */
        this.statusListeners = [];

        this.robot.onStateAttributesUpdated(() => {
            this.updateSuspended();
        });
        this.valetudoHelper.onFriendlyNameChanged(() => {
            this.restart();
        });
        this.config.onUpdate((key) => {
            if (key === "voiceAssistant" && this.getConfig().enabled !== this.isEnabled) {
                this.restart();
            }
        });

        this.start();
    }

    /**
     * @public
     * @returns {boolean}
     */
    isSupported() {
        return AudioRecorder.IS_SUPPORTED();
    }

    /**
     * @public
     * @returns {any}
     */
    getConfig() {
        return this.config.get("voiceAssistant");
    }

    /**
     * @public
     * @param {object} changes
     * @param {boolean} changes.enabled
     * @param {number} changes.microphoneGain
     * @param {boolean} changes.wakeSound
     * @param {boolean} changes.listenWhileCleaning
     */
    setConfig(changes) {
        const config = {
            ...this.getConfig(),
            enabled: changes.enabled,
            microphoneGain: changes.microphoneGain,
            wakeSound: changes.wakeSound,
            listenWhileCleaning: changes.listenWhileCleaning
        };

        if (config.enabled && !config.hasBeenEnabled) {
            config.hasBeenEnabled = true;

            if (config.activeWakeWords.length === 0) {
                config.activeWakeWords = [DEFAULT_WAKE_WORD];
            }
        }

        this.config.set("voiceAssistant", config);

        this.process?.send({
            type: "changeOptions",
            microphoneGain: changes.microphoneGain,
            wakeSound: changes.wakeSound
        });
        this.updateSuspended();
    }

    /**
     * Home Assistant will set a new one the next time it connects
     *
     * @public
     */
    forgetEncryptionKey() {
        this.config.set("voiceAssistant", {
            ...this.getConfig(),
            encryptionKey: ""
        });

        this.restart();
    }

    /**
     * @public
     */
    testSpeaker() {
        this.process?.send({type: "testSpeaker"});
    }

    /**
     * @public
     * @returns {Promise<any>} undefined if it isn't running
     */
    async getStatus() {
        if (!this.process) {
            return undefined;
        }

        return new Promise(resolve => {
            const timeout = setTimeout(() => {
                done(undefined);
            }, STATUS_TIMEOUT);
            const done = (status) => {
                clearTimeout(timeout);
                this.statusListeners = this.statusListeners.filter(listener => {
                    return listener !== done;
                });

                resolve(status);
            };

            this.statusListeners.push(done);
            this.process.send({type: "getStatus"});
        });
    }

    /**
     * @private
     * @returns {boolean}
     */
    shouldBeSuspended() {
        const status = this.robot.state.getFirstMatchingAttribute({attributeClass: StatusStateAttribute.name});

        return status?.isActiveState === true && !this.getConfig().listenWhileCleaning;
    }

    /**
     * @private
     */
    updateSuspended() {
        const shouldBeSuspended = this.shouldBeSuspended();

        if (this.isSuspended !== shouldBeSuspended) {
            this.isSuspended = shouldBeSuspended;

            this.process?.send({type: "suspend", suspended: shouldBeSuspended});
        }
    }

    /**
     * @private
     */
    start() {
        const config = this.getConfig();

        this.isEnabled = config.enabled;
        if (!config.enabled || this.isShutdown || !this.isSupported()) {
            this.networkAdvertisementManager.setAdditionalServices([]);

            return;
        }

        this.isSuspended = this.shouldBeSuspended();
        const startedAt = Date.now();
        // It has to be require.resolve, as it would otherwise be missing in the binaries
        const voiceProcess = childProcess.fork(require.resolve("./VoiceProcess"), [], {execArgv: []});

        this.process = voiceProcess;
        voiceProcess.on("message", (message) => {
            this.handleMessage(message);
        });
        voiceProcess.on("error", (err) => {
            Logger.warn("Voice assistant:", err);
        });
        voiceProcess.on("exit", (code) => {
            if (this.process !== voiceProcess) {
                return; // Stopped on purpose
            }
            this.process = undefined;

            if (Date.now() - startedAt > STABLE_RUNTIME) {
                this.restartDelay = MIN_RESTART_DELAY;
            }

            Logger.warn(`The voice assistant stopped unexpectedly (${code}). Starting it again in ${this.restartDelay / 1000}s`);
            this.restartTimeout = setTimeout(() => {
                this.start();
            }, this.restartDelay);
            this.restartDelay = Math.min(this.restartDelay * 2, MAX_RESTART_DELAY);
        });

        voiceProcess.send({
            type: "start",
            options: {
                port: ESPHomeServer.DEFAULT_PORT,
                encryptionKey: config.encryptionKey,
                microphoneGain: config.microphoneGain,
                suspended: this.isSuspended,
                settings: {
                    activeWakeWords: config.activeWakeWords,
                    microphoneMuted: config.microphoneMuted,
                    speakerMuted: config.speakerMuted,
                    volume: config.volume,
                    wakeSound: config.wakeSound
                },
                deviceInfo: {
                    name: this.getNodeName(),
                    friendly_name: this.valetudoHelper.getFriendlyName(),
                    mac_address: this.getMacAddress().toUpperCase(),
                    esphome_version: Tools.GET_VALETUDO_VERSION(),
                    compilation_time: Tools.GET_BUILD_TIMESTAMP(),
                    manufacturer: this.robot.getManufacturer(),
                    model: this.robot.getModelName(),
                    webserver_port: this.config.get("webserver")?.port ?? 80
                }
            }
        });

        this.advertise();
    }

    /**
     * @private
     * @returns {string}
     */
    getNodeName() {
        return Tools.GET_ZEROCONF_HOSTNAME().replace(".local", "");
    }

    /**
     * @private
     * @returns {string}
     */
    getMacAddress() {
        return Tools.GET_NETWORK_INTERFACE_MACS_FROM_NODEJS()[0] ?? "02:00:00:00:00:00";
    }

    /**
     * @private
     */
    advertise() {
        // With the first one, Home Assistant asks for the key
        const encryptionProperty = this.getConfig().encryptionKey !== "" ? "api_encryption" : "api_encryption_supported";

        this.networkAdvertisementManager.setAdditionalServices([{
            name: this.getNodeName(),
            type: "esphomelib",
            port: ESPHomeServer.DEFAULT_PORT,
            txt: {
                friendly_name: this.valetudoHelper.getFriendlyName(),
                version: Tools.GET_VALETUDO_VERSION(),
                mac: this.getMacAddress().replaceAll(":", "").toLowerCase(),
                platform: "Valetudo",
                board: this.robot.getModelName(),
                network: "wifi",
                [encryptionProperty]: "Noise_NNpsk0_25519_ChaChaPoly_SHA256"
            }
        }]);
    }

    /**
     * @private
     * @param {any} message
     */
    handleMessage(message) {
        switch (message.type) {
            case "log":
                Logger[message.level](`Voice assistant: ${message.message}`);
                break;
            case "encryptionKey":
                this.config.set("voiceAssistant", {
                    ...this.getConfig(),
                    encryptionKey: message.encryptionKey
                });
                this.advertise();
                break;
            case "settings":
                this.config.set("voiceAssistant", {
                    ...this.getConfig(),
                    activeWakeWords: message.settings.activeWakeWords,
                    microphoneMuted: message.settings.microphoneMuted,
                    speakerMuted: message.settings.speakerMuted,
                    volume: message.settings.volume
                });
                break;
            case "status":
                this.statusListeners.forEach(listener => {
                    listener(message.status);
                });
                break;
        }
    }

    /**
     * @private
     */
    restart() {
        this.restartPromise = (this.restartPromise ?? Promise.resolve()).then(async () => {
            await this.stop();
            this.start();
        }).catch(err => {
            Logger.error("Error while restarting the voice assistant", err);
        });
    }

    /**
     * @private
     * @returns {Promise<void>}
     */
    async stop() {
        clearTimeout(this.restartTimeout);
        this.restartDelay = MIN_RESTART_DELAY;

        const voiceProcess = this.process;
        if (!voiceProcess) {
            return;
        }
        this.process = undefined;

        await new Promise(resolve => {
            const timeout = setTimeout(() => {
                voiceProcess.kill("SIGKILL");
            }, STOP_TIMEOUT);

            voiceProcess.once("exit", () => {
                clearTimeout(timeout);
                resolve();
            });
            voiceProcess.send({type: "stop"}, () => {
                /* intentional. If this fails, it is already gone */
            });
        });
    }

    /**
     * @public
     * @returns {Promise<void>}
     */
    async shutdown() {
        this.isShutdown = true;

        await this.stop();
    }
}

module.exports = VoiceAssistantManager;
