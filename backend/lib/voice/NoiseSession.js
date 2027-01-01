const crypto = require("crypto");
const NoiseCipher = require("./NoiseCipher");

const PROTOCOL_NAME = "Noise_NNpsk0_25519_ChaChaPoly_SHA256";
const X25519_PUBLIC_KEY_PREFIX = Buffer.from("302a300506032b656e032100", "hex");
const KEY_LENGTH = 32;

/**
 * @param {...Buffer} data
 * @returns {Buffer}
 */
function sha256(...data) {
    const hash = crypto.createHash("sha256");

    data.forEach(d => {
        hash.update(d);
    });

    return hash.digest();
}

/**
 * @param {Buffer} chainingKey
 * @param {Buffer} input
 * @param {number} count
 * @returns {Array<Buffer>}
 */
function hkdf(chainingKey, input, count) {
    const output = Buffer.from(crypto.hkdfSync("sha256", input, chainingKey, Buffer.alloc(0), count * KEY_LENGTH));

    return Array.from({length: count}, (_, i) => {
        return output.subarray(i * KEY_LENGTH, (i + 1) * KEY_LENGTH);
    });
}

/**
 * The responder's side of the encryption used by the ESPHome native API
 *
 * @see https://noiseprotocol.org/noise.html
 */
class NoiseSession {
    /**
     * @param {object} options
     * @param {Buffer} options.key
     * @param {Buffer} options.prologue
     */
    constructor(options) {
        const name = Buffer.from(PROTOCOL_NAME);

        this.psk = options.key;
        this.hash = name.length <= KEY_LENGTH ? Buffer.concat([name], KEY_LENGTH) : sha256(name);
        this.chainingKey = this.hash;
        /** @type {NoiseCipher|undefined} */
        this.cipher = undefined;
        /** @type {NoiseCipher|undefined} */
        this.receiveCipher = undefined;
        /** @type {NoiseCipher|undefined} */
        this.sendCipher = undefined;

        this.mixHash(options.prologue);
    }

    /**
     * @private
     * @param {Buffer} data
     */
    mixHash(data) {
        this.hash = sha256(this.hash, data);
    }

    /**
     * @private
     * @param {Buffer} input
     */
    mixKey(input) {
        const [chainingKey, key] = hkdf(this.chainingKey, input, 2);

        this.chainingKey = chainingKey;
        this.cipher = new NoiseCipher(key);
    }

    /**
     * Takes the message of the initiator and returns the one that should be sent back.
     * Throws if the initiator uses a different key
     *
     * @public
     * @param {Buffer} message
     * @returns {Buffer}
     */
    handshake(message) {
        if (message.length < KEY_LENGTH + NoiseCipher.TAG_LENGTH) {
            throw new Error("Handshake message is too short");
        }

        const [chainingKey, pskHash, pskKey] = hkdf(this.chainingKey, this.psk, 3);
        this.chainingKey = chainingKey;
        this.mixHash(pskHash);
        this.cipher = new NoiseCipher(pskKey);

        const remoteKey = message.subarray(0, KEY_LENGTH);
        this.mixHash(remoteKey);
        this.mixKey(remoteKey);

        const payload = message.subarray(KEY_LENGTH);
        this.cipher.decrypt(payload, this.hash);
        this.mixHash(payload);

        const {publicKey, privateKey} = crypto.generateKeyPairSync("x25519");
        const localKey = publicKey.export({type: "spki", format: "der"}).subarray(-KEY_LENGTH);
        this.mixHash(localKey);
        this.mixKey(localKey);
        this.mixKey(crypto.diffieHellman({
            privateKey: privateKey,
            publicKey: crypto.createPublicKey({
                key: Buffer.concat([X25519_PUBLIC_KEY_PREFIX, remoteKey]),
                type: "spki",
                format: "der"
            })
        }));

        const response = this.cipher.encrypt(Buffer.alloc(0), this.hash);
        const [receiveKey, sendKey] = hkdf(this.chainingKey, Buffer.alloc(0), 2);

        this.receiveCipher = new NoiseCipher(receiveKey);
        this.sendCipher = new NoiseCipher(sendKey);

        return Buffer.concat([localKey, response]);
    }

    /**
     * @public
     * @param {Buffer} data
     * @returns {Buffer}
     */
    encrypt(data) {
        return this.sendCipher.encrypt(data);
    }

    /**
     * @public
     * @param {Buffer} data
     * @returns {Buffer}
     */
    decrypt(data) {
        return this.receiveCipher.decrypt(data);
    }
}

NoiseSession.KEY_LENGTH = KEY_LENGTH;

module.exports = NoiseSession;
