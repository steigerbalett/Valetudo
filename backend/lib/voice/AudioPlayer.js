const axios = require("axios").default;
const childProcess = require("child_process");
const EventEmitter = require("events").EventEmitter;
const http = require("http");
const https = require("https");
const WavParser = require("./WavParser");

const SAMPLE_RATE = 48000;
const OPEN_DELAY = 100;
const OPEN_ATTEMPTS = 10;
const OPEN_RETRY_DELAY = 400;
const DOWNLOAD_TIMEOUT = 30 * 1000;

/** @typedef {import("./WavParser").AudioFormat} AudioFormat */

/**
 * @typedef {object} PlaybackItem
 * @property {string} [url]
 * @property {Buffer} [samples] 16 bit mono with the sample rate of AudioPlayer.SAMPLE_RATE
 */

/**
 * Plays just one thing at a time. Starting something new stops what is currently playing
 *
 * Emits "changed"
 */
class AudioPlayer extends EventEmitter {
    /**
     * @param {object} options
     * @param {number} options.volume 0-1
     * @param {boolean} options.muted
     * @param {(level: string, message: string) => void} options.log
     */
    constructor(options) {
        super();

        this.volume = options.volume;
        this.muted = options.muted;
        this.log = options.log;

        /** @type {AbortController|undefined} */
        this.current = undefined;
    }

    /**
     * @public
     * @param {Array<PlaybackItem>} items
     * @returns {Promise<boolean>} false if there was an error or if it was stopped
     */
    async play(items) {
        this.stop();

        const controller = new AbortController();
        this.current = controller;

        try {
            for (const item of items) {
                await this.playItem(item, controller.signal);

                if (controller.signal.aborted) {
                    return false;
                }
            }

            return true;
        } catch (err) {
            if (!controller.signal.aborted) {
                this.log("warn", `Playback failed: ${err.message}`);
            }

            return false;
        } finally {
            if (this.current === controller) {
                this.current = undefined;
            }
        }
    }

    /**
     * @public
     */
    stop() {
        this.current?.abort();
        this.current = undefined;
    }

    /**
     * @private
     * @param {PlaybackItem} item
     * @param {AbortSignal} signal
     * @returns {Promise<void>}
     */
    async playItem(item, signal) {
        if (item.samples) {
            const samples = [item.samples];

            return this.playSamples(async () => {
                return samples.shift();
            }, {sampleRate: SAMPLE_RATE, channels: 1}, signal);
        }

        const response = await axios.get(item.url, {
            responseType: "stream",
            signal: signal,
            timeout: DOWNLOAD_TIMEOUT,
            maxRedirects: 5,
            proxy: false,
            // No connection should be kept after the playback
            httpAgent: new http.Agent({keepAlive: false}),
            httpsAgent: new https.Agent({keepAlive: false})
        });
        const iterator = response.data[Symbol.asyncIterator]();

        try {
            const parser = new WavParser();
            let samples;

            while (samples === undefined) {
                const {value, done} = await iterator.next();

                if (done) {
                    throw new Error("Incomplete .wav file");
                }

                samples = parser.push(value);
            }

            await this.playSamples(async () => {
                if (samples !== undefined) {
                    const firstSamples = samples;
                    samples = undefined;

                    return firstSamples;
                }

                return (await iterator.next()).value;
            }, parser.format, signal);
        } finally {
            response.data.destroy();
        }
    }

    /**
     * @private
     * @param {() => Promise<Buffer|undefined>} getNextChunk undefined at the end
     * @param {AudioFormat} format
     * @param {AbortSignal} signal
     * @returns {Promise<void>}
     */
    async playSamples(getNextChunk, format, signal) {
        const sink = await this.openSink(format, signal);
        const handleAbort = () => {
            sink.process.kill("SIGKILL");
        };
        signal.addEventListener("abort", handleAbort);

        try {
            let remainder = Buffer.alloc(0);
            let chunk = await getNextChunk();

            while (chunk !== undefined && !signal.aborted && !sink.isClosed()) {
                const samples = remainder.length > 0 ? Buffer.concat([remainder, chunk]) : chunk;
                const usableLength = samples.length - samples.length % 2;

                remainder = Buffer.from(samples.subarray(usableLength));

                if (usableLength > 0 && !sink.process.stdin.write(this.applyVolume(samples.subarray(0, usableLength)))) {
                    await Promise.race([
                        new Promise(resolve => {
                            sink.process.stdin.once("drain", resolve);
                        }),
                        sink.closed
                    ]);
                }

                chunk = await getNextChunk();
            }

            sink.process.stdin.end();

            const error = await sink.closed;
            if (error && !signal.aborted) {
                throw new Error(error);
            }
        } finally {
            signal.removeEventListener("abort", handleAbort);
            sink.process.kill("SIGKILL");
        }
    }

    /**
     * The speaker might currently be used by the firmware of the robot, which usually doesn't take long
     *
     * @private
     * @param {AudioFormat} format
     * @param {AbortSignal} signal
     * @returns {Promise<{process: import("child_process").ChildProcess, closed: Promise<string|undefined>, isClosed: () => boolean}>}
     */
    async openSink(format, signal) {
        let error;

        for (let attempt = 0; attempt < OPEN_ATTEMPTS && !signal.aborted; attempt++) {
            const process = childProcess.spawn(
                "aplay",
                ["-q", "-t", "raw", "-f", "S16_LE", "-r", `${format.sampleRate}`, "-c", `${format.channels}`],
                {stdio: ["pipe", "ignore", "pipe"]}
            );
            let errorOutput = "";
            let isClosed = false;

            process.stdin.on("error", () => {
                /* intentional. The process being gone is handled below */
            });
            process.stderr.on("data", (data) => {
                errorOutput = `${errorOutput}${data}`.slice(-500);
            });
            const closed = new Promise(resolve => {
                process.on("error", (err) => {
                    isClosed = true;
                    resolve(err.message);
                });
                process.on("close", (code) => {
                    isClosed = true;
                    resolve(code === 0 ? undefined : errorOutput.trim() || `aplay stopped with code ${code}`);
                });
            });

            await Promise.race([closed, AudioPlayer.SLEEP(OPEN_DELAY)]);

            if (!isClosed) {
                return {
                    process: process,
                    closed: closed,
                    isClosed: () => {
                        return isClosed;
                    }
                };
            }

            error = await closed;
            await AudioPlayer.SLEEP(OPEN_RETRY_DELAY);
        }

        throw new Error(error ?? "Stopped");
    }

    /**
     * @private
     * @param {Buffer} samples
     * @returns {Buffer}
     */
    applyVolume(samples) {
        // Squared, as the perceived loudness isn't linear
        const factor = this.muted ? 0 : this.volume ** 2;
        const output = Buffer.allocUnsafe(samples.length);

        for (let i = 0; i < samples.length; i += 2) {
            output.writeInt16LE(Math.round(samples.readInt16LE(i) * factor), i);
        }

        return output;
    }

    /**
     * @public
     * @param {number} ms
     * @returns {Promise<void>}
     */
    static SLEEP(ms) {
        return new Promise(resolve => {
            setTimeout(resolve, ms);
        });
    }
}

AudioPlayer.SAMPLE_RATE = SAMPLE_RATE;

module.exports = AudioPlayer;
