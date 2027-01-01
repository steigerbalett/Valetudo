const MAX_HEADER_SIZE = 64 * 1024;

/**
 * @typedef {object} AudioFormat
 * @property {number} sampleRate
 * @property {number} channels
 */

/**
 * Turns the body of a .wav file into just the samples.
 * The sizes in the header are not trusted, as they're not known in advance if something is being generated on the fly
 */
class WavParser {
    constructor() {
        this.header = Buffer.alloc(0);
        /** @type {AudioFormat|undefined} */
        this.format = undefined;
    }

    /**
     * @param {Buffer} chunk
     * @returns {Buffer|undefined} undefined as long as the header is incomplete
     */
    push(chunk) {
        if (this.format !== undefined) {
            return chunk;
        }

        this.header = Buffer.concat([this.header, chunk]);
        const header = this.header;

        if (header.length < 12) {
            return undefined;
        }
        if (header.toString("latin1", 0, 4) !== "RIFF" || header.toString("latin1", 8, 12) !== "WAVE") {
            throw new Error("Not a .wav file");
        }

        let format;
        let position = 12;
        while (position + 8 <= header.length) {
            const id = header.toString("latin1", position, position + 4);
            const size = header.readUInt32LE(position + 4);

            if (id === "data") {
                if (format === undefined) {
                    throw new Error("Invalid .wav file");
                }

                this.format = format;
                this.header = Buffer.alloc(0);

                return header.subarray(position + 8);
            }

            if (id === "fmt ") {
                if (position + 8 + 16 > header.length) {
                    break;
                }

                if (![1, 0xfffe].includes(header.readUInt16LE(position + 8)) || header.readUInt16LE(position + 22) !== 16) {
                    throw new Error("Only 16 bit PCM is supported");
                }

                format = {
                    channels: header.readUInt16LE(position + 10),
                    sampleRate: header.readUInt32LE(position + 12)
                };
            }

            position += 8 + size + (size % 2);
        }

        if (header.length > MAX_HEADER_SIZE) {
            throw new Error("Invalid .wav file");
        }

        return undefined;
    }
}

module.exports = WavParser;
