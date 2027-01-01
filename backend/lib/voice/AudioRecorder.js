const childProcess = require("child_process");
const EventEmitter = require("events").EventEmitter;
const fs = require("fs");
const MicroFrontend = require("./MicroFrontend");

const MICROPHONE_CARD_PATH = "/proc/asound/snddmic";
const CAPTURE_CHANNELS = 8;
/**
 * Three microphones on channels 0 to 2. 3 is a copy of 2, and there is nothing on the other ones.
 * Mixing them would cancel out some frequencies depending on where the sound comes from, so just one of them is used
 */
const CAPTURE_CHANNEL = 1;
const BYTES_PER_FRAME = CAPTURE_CHANNELS * 2;

const VOLUME_CONTROLS = Object.freeze(["L0", "R0", "L1", "R1", "L2", "R2", "L3", "R3"]);
const VOLUME_MUTED = 0;
const VOLUME_0DB = 160;
const VOLUME_STEPS_PER_DB = 1 / 0.75;

const STALL_TIMEOUT = 10 * 1000;
const MIN_RESTART_DELAY = 2 * 1000;
const MAX_RESTART_DELAY = 5 * 60 * 1000;

/**
 * Records from the digital microphones. The ones of these robots are muted unless this is recording.
 *
 * Emits "audio" (Int16Array, 16kHz mono)
 */
class AudioRecorder extends EventEmitter {
    /**
     * @param {object} options
     * @param {number} options.gain dB
     * @param {(level: string, message: string) => void} options.log
     */
    constructor(options) {
        super();

        this.gain = options.gain;
        this.log = options.log;

        this.shouldRecord = false;
        this.restartDelay = MIN_RESTART_DELAY;
        this.level = 0;
        /** @type {import("child_process").ChildProcess|undefined} */
        this.process = undefined;
        this.mixerQueue = Promise.resolve();
    }

    /**
     * @public
     * @returns {boolean}
     */
    isRecording() {
        return this.shouldRecord;
    }

    /**
     * @public
     * @returns {number} dBFS
     */
    getLevel() {
        return Math.round(20 * Math.log10(Math.max(this.level, 1) / 32768));
    }

    /**
     * @public
     */
    start() {
        if (this.shouldRecord) {
            return;
        }

        this.shouldRecord = true;
        this.restartDelay = MIN_RESTART_DELAY;
        this.applyVolume();
        this.spawn();
    }

    /**
     * @public
     * @returns {Promise<void>} Resolves once the microphones are muted
     */
    stop() {
        if (this.shouldRecord) {
            this.shouldRecord = false;
            this.level = 0;

            clearTimeout(this.restartTimeout);
            clearTimeout(this.stallTimeout);
            this.process?.kill("SIGKILL");
            this.process = undefined;

            this.applyVolume();
        }

        return this.mixerQueue;
    }

    /**
     * @public
     * @param {number} gain dB
     */
    setGain(gain) {
        this.gain = gain;

        if (this.shouldRecord) {
            this.applyVolume();
        }
    }

    /**
     * @private
     * @returns {string}
     */
    getCardNumber() {
        return fs.readlinkSync(MICROPHONE_CARD_PATH).replace("card", "");
    }

    /**
     * @private
     */
    applyVolume() {
        const volume = this.shouldRecord ? Math.round(VOLUME_0DB + this.gain * VOLUME_STEPS_PER_DB) : VOLUME_MUTED;

        // One after the other so that the last change always wins
        this.mixerQueue = this.mixerQueue.then(async () => {
            for (const control of VOLUME_CONTROLS) {
                await this.setVolume(control, volume);
            }
        }).catch((err) => {
            this.log("warn", `Failed to set the volume of the microphones: ${err.message}`);
        });
    }

    /**
     * @private
     * @param {string} control
     * @param {number} volume
     * @returns {Promise<void>}
     */
    setVolume(control, volume) {
        return new Promise((resolve, reject) => {
            childProcess.execFile(
                "amixer",
                ["-q", "-c", this.getCardNumber(), "cset", `name=${control} volume`, `${volume}`],
                {timeout: 5000},
                (err) => {
                    err ? reject(err) : resolve();
                }
            );
        });
    }

    /**
     * @private
     */
    spawn() {
        let card;
        try {
            card = this.getCardNumber();
        } catch (err) {
            this.log("warn", "There are no microphones");

            return;
        }

        const process = childProcess.spawn(
            "arecord",
            [
                "-q",
                "-D", `hw:${card},0`,
                "-t", "raw",
                "-f", "S16_LE",
                "-r", `${MicroFrontend.SAMPLE_RATE}`,
                "-c", `${CAPTURE_CHANNELS}`
            ],
            {stdio: ["ignore", "pipe", "pipe"]}
        );
        let remainder = Buffer.alloc(0);
        let errorOutput = "";
        let isDone = false;

        const handleEnd = (reason) => {
            if (isDone) {
                return;
            }
            isDone = true;

            if (this.process !== process) {
                return; // Stopped on purpose
            }

            this.process = undefined;
            clearTimeout(this.stallTimeout);

            this.log("warn", `Recording stopped: ${errorOutput.trim() || reason}. Trying again in ${this.restartDelay / 1000}s`);
            this.restartTimeout = setTimeout(() => {
                this.spawn();
            }, this.restartDelay);
            this.restartDelay = Math.min(this.restartDelay * 2, MAX_RESTART_DELAY);
        };
        const watchForStalls = () => {
            clearTimeout(this.stallTimeout);
            this.stallTimeout = setTimeout(() => {
                process.kill("SIGKILL");
            }, STALL_TIMEOUT);
        };

        this.process = process;
        watchForStalls();

        process.on("error", (err) => {
            handleEnd(err.message);
        });
        process.on("close", (code) => {
            handleEnd(`exit code ${code}`);
        });
        process.stderr.on("data", (data) => {
            errorOutput = `${errorOutput}${data}`.slice(-500);
        });
        process.stdout.on("data", (data) => {
            if (this.process !== process) {
                return;
            }

            const buffer = remainder.length > 0 ? Buffer.concat([remainder, data]) : data;
            const frameCount = Math.floor(buffer.length / BYTES_PER_FRAME);

            remainder = Buffer.from(buffer.subarray(frameCount * BYTES_PER_FRAME));

            if (frameCount > 0) {
                const samples = new Int16Array(frameCount);

                for (let i = 0; i < frameCount; i++) {
                    samples[i] = buffer.readInt16LE(i * BYTES_PER_FRAME + CAPTURE_CHANNEL * 2);
                }

                this.restartDelay = MIN_RESTART_DELAY;
                watchForStalls();
                this.updateLevel(samples);
                this.emit("audio", samples);
            }
        });
    }

    /**
     * Follows loud sounds immediately, and then falls for about a second
     *
     * @private
     * @param {Int16Array} samples
     */
    updateLevel(samples) {
        const mean = samples.reduce((sum, sample) => {
            return sum + sample;
        }, 0) / samples.length;
        const rms = Math.sqrt(samples.reduce((sum, sample) => {
            return sum + (sample - mean) ** 2;
        }, 0) / samples.length);

        this.level = Math.max(rms, this.level * (1 - Math.min(1, samples.length / MicroFrontend.SAMPLE_RATE)));
    }

    /**
     * @public
     * @returns {boolean}
     */
    static IS_SUPPORTED() {
        return fs.existsSync(MICROPHONE_CARD_PATH);
    }
}

AudioRecorder.MIN_GAIN = 0;
AudioRecorder.MAX_GAIN = 40;

module.exports = AudioRecorder;
