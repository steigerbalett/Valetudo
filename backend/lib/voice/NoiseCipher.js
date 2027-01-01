const crypto = require("crypto");

const TAG_LENGTH = 16;

/**
 * @see https://noiseprotocol.org/noise.html#the-cipherstate-object
 */
class NoiseCipher {
    /**
     * @param {Buffer} key
     */
    constructor(key) {
        this.key = key;
        this.counter = BigInt(0);
    }

    /**
     * @private
     * @returns {Buffer}
     */
    getNonce() {
        const nonce = Buffer.alloc(12);

        nonce.writeBigUInt64LE(this.counter++, 4);

        return nonce;
    }

    /**
     * @param {Buffer} data
     * @param {Buffer} [additionalData]
     * @returns {Buffer}
     */
    encrypt(data, additionalData) {
        const cipher = crypto.createCipheriv("chacha20-poly1305", this.key, this.getNonce(), {authTagLength: TAG_LENGTH});

        if (additionalData) {
            cipher.setAAD(additionalData, {plaintextLength: data.length});
        }

        return Buffer.concat([cipher.update(data), cipher.final(), cipher.getAuthTag()]);
    }

    /**
     * Throws if the data wasn't encrypted with the same key
     *
     * @param {Buffer} data
     * @param {Buffer} [additionalData]
     * @returns {Buffer}
     */
    decrypt(data, additionalData) {
        if (data.length < TAG_LENGTH) {
            throw new Error("Encrypted message is too short");
        }

        const ciphertext = data.subarray(0, data.length - TAG_LENGTH);
        const decipher = crypto.createDecipheriv("chacha20-poly1305", this.key, this.getNonce(), {authTagLength: TAG_LENGTH});

        decipher.setAuthTag(data.subarray(data.length - TAG_LENGTH));
        if (additionalData) {
            decipher.setAAD(additionalData, {plaintextLength: ciphertext.length});
        }

        return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    }
}

NoiseCipher.TAG_LENGTH = TAG_LENGTH;

module.exports = NoiseCipher;
