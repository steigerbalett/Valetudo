const EventEmitter = require("events").EventEmitter;
const NoiseSession = require("./NoiseSession");
const Protobufs = require("./generated/esphome_protobufs");

const MAX_OUTSTANDING_BYTES = 1024 * 1024;
const HANDSHAKE_TIMEOUT = 15 * 1000;
const IDLE_TIMEOUT = 150 * 1000;
const FRAME_INDICATOR = 0x01;
const PLAINTEXT_FRAME_INDICATOR = 0x00;
const MAX_PLAINTEXT_MESSAGE_SIZE = 65535;

/**
 * Messages without any contents are sent without a protobuf type
 *
 * @type {Object<string, [number, string?]>}
 */
const MESSAGES = Object.freeze({
    HelloRequest: [1, "HelloRequest"],
    HelloResponse: [2, "HelloResponse"],
    AuthenticationRequest: [3],
    AuthenticationResponse: [4, "AuthenticationResponse"],
    DisconnectRequest: [5],
    DisconnectResponse: [6],
    PingRequest: [7],
    PingResponse: [8],
    DeviceInfoRequest: [9],
    DeviceInfoResponse: [10, "DeviceInfoResponse"],
    ListEntitiesRequest: [11],
    ListEntitiesSwitchResponse: [17, "ListEntitiesSwitchResponse"],
    ListEntitiesDoneResponse: [19],
    SubscribeStatesRequest: [20],
    SwitchStateResponse: [26, "SwitchStateResponse"],
    SwitchCommandRequest: [33, "SwitchCommandRequest"],
    ListEntitiesMediaPlayerResponse: [63, "ListEntitiesMediaPlayerResponse"],
    MediaPlayerStateResponse: [64, "MediaPlayerStateResponse"],
    MediaPlayerCommandRequest: [65, "MediaPlayerCommandRequest"],
    SubscribeVoiceAssistantRequest: [89, "SubscribeVoiceAssistantRequest"],
    VoiceAssistantRequest: [90, "VoiceAssistantRequest"],
    VoiceAssistantResponse: [91, "VoiceAssistantResponse"],
    VoiceAssistantEventResponse: [92, "VoiceAssistantEventResponse"],
    VoiceAssistantAudio: [106, "VoiceAssistantAudio"],
    VoiceAssistantTimerEventResponse: [115, "VoiceAssistantTimerEventResponse"],
    VoiceAssistantAnnounceRequest: [119, "VoiceAssistantAnnounceRequest"],
    VoiceAssistantAnnounceFinished: [120, "VoiceAssistantAnnounceFinished"],
    VoiceAssistantConfigurationRequest: [121, "VoiceAssistantConfigurationRequest"],
    VoiceAssistantConfigurationResponse: [122, "VoiceAssistantConfigurationResponse"],
    VoiceAssistantSetConfiguration: [123, "VoiceAssistantSetConfiguration"],
    NoiseEncryptionSetKeyRequest: [124, "NoiseEncryptionSetKeyRequest"],
    NoiseEncryptionSetKeyResponse: [125, "NoiseEncryptionSetKeyResponse"]
});
const MESSAGE_NAMES = new Map(Object.entries(MESSAGES).map(([name, [id]]) => {
    return [id, name];
}));

/**
 * @param {number} value
 * @returns {Array<number>}
 */
function encodeVarint(value) {
    const output = [];

    while (value > 0x7f) {
        output.push((value & 0x7f) | 0x80);
        value >>>= 7;
    }
    output.push(value);

    return output;
}

/**
 * A single client of the ESPHomeServer. Handles the encryption as well as the encoding of all messages
 *
 * Emits "message" (name, content) and "close"
 */
class ESPHomeConnection extends EventEmitter {
    /**
     * @param {object} options
     * @param {import("net").Socket} options.socket
     * @param {Buffer} [options.key] Without one, the client is expected to set it
     * @param {string} options.name
     * @param {string} options.macAddress
     * @param {(level: string, message: string) => void} options.log
     */
    constructor(options) {
        super();

        this.socket = options.socket;
        this.key = options.key;
        this.name = options.name;
        this.macAddress = options.macAddress;
        this.log = options.log;

        this.address = this.socket.remoteAddress;
        this.wantsStates = false;
        this.buffer = Buffer.alloc(0);
        /** @type {Buffer|undefined} */
        this.clientHello = undefined;
        /** @type {NoiseSession|undefined} */
        this.session = undefined;
        this.isPlaintext = false;

        this.socket.setNoDelay(true);
        this.socket.setTimeout(HANDSHAKE_TIMEOUT);

        this.socket.on("timeout", () => {
            this.log("debug", `Connection from ${this.address} timed out`);
            this.socket.destroy();
        });
        this.socket.on("error", (err) => {
            this.log("debug", `Connection from ${this.address} failed: ${err.message}`);
        });
        this.socket.on("close", () => {
            this.emit("close");
        });
        this.socket.on("data", (data) => {
            try {
                this.handleData(data);
            } catch (err) {
                this.log("warn", `Closing the connection from ${this.address}: ${err.message}`);
                this.socket.destroy();
            }
        });
    }

    /**
     * @private
     * @param {Buffer} data
     */
    handleData(data) {
        this.buffer = this.buffer.length > 0 ? Buffer.concat([this.buffer, data]) : data;

        while (this.buffer.length > 0 && !this.socket.destroyed) {
            if (this.buffer[0] === PLAINTEXT_FRAME_INDICATOR && this.key === undefined && this.clientHello === undefined) {
                if (!this.handlePlaintextFrame()) {
                    return;
                }

                continue;
            }

            if (this.buffer[0] !== FRAME_INDICATOR || this.isPlaintext) {
                // The client doesn't know yet that it has to use encryption. This tells it
                this.writeFrame(Buffer.concat([Buffer.from([0x01]), Buffer.from("Encryption is required")]));
                this.socket.end();
                this.buffer = Buffer.alloc(0);

                return;
            }

            if (this.buffer.length < 3) {
                return;
            }

            const length = this.buffer.readUInt16BE(1);
            if (this.buffer.length < 3 + length) {
                return;
            }

            const frame = this.buffer.subarray(3, 3 + length);
            this.buffer = this.buffer.subarray(3 + length);

            this.handleFrame(frame);
        }
    }

    /**
     * Only used as long as there is no key
     *
     * @private
     * @returns {boolean} false if there is more data required
     */
    handlePlaintextFrame() {
        const header = [];
        let position = 1;

        while (header.length < 2) {
            let value = 0;
            let byte;
            let shift = 0;

            do {
                if (position >= this.buffer.length) {
                    return false;
                }
                if (shift > 21) {
                    throw new Error("Invalid message");
                }

                byte = this.buffer[position++];
                value |= (byte & 0x7f) << shift;
                shift += 7;
            } while (byte & 0x80);

            header.push(value);
        }

        const [length, type] = header;
        if (length > MAX_PLAINTEXT_MESSAGE_SIZE) {
            throw new Error("Message is too long");
        }
        if (this.buffer.length < position + length) {
            return false;
        }

        const content = this.buffer.subarray(position, position + length);
        this.buffer = this.buffer.subarray(position + length);

        if (!this.isPlaintext) {
            this.isPlaintext = true;
            this.socket.setTimeout(IDLE_TIMEOUT);
        }
        this.handleMessage(type, content);

        return true;
    }

    /**
     * @private
     * @param {Buffer} frame
     */
    handleFrame(frame) {
        if (this.clientHello === undefined) {
            this.clientHello = Buffer.from(frame);
            this.writeFrame(Buffer.from(`\x01${this.name}\0${this.macAddress.replaceAll(":", "").toLowerCase()}\0`, "latin1"));

            return;
        }

        if (this.session === undefined) {
            const helloLength = Buffer.alloc(2);
            helloLength.writeUInt16BE(this.clientHello.length);

            const session = new NoiseSession({
                // This is what ESPHome uses for setting the key. It protects against someone who is just listening
                key: this.key ?? Buffer.alloc(NoiseSession.KEY_LENGTH),
                prologue: Buffer.concat([Buffer.from("NoiseAPIInit"), helloLength, this.clientHello])
            });
            let response;

            try {
                if (frame[0] !== 0) {
                    throw new Error("Bad handshake");
                }

                response = session.handshake(frame.subarray(1));
            } catch (err) {
                // This exact text makes the client ask for a new encryption key
                this.writeFrame(Buffer.concat([Buffer.from([0x01]), Buffer.from("Handshake MAC failure")]));
                this.socket.end();
                this.log("warn", `Refused a connection from ${this.address}, as it used the wrong encryption key`);

                return;
            }

            this.writeFrame(Buffer.concat([Buffer.from([0x00]), response]));
            this.session = session;
            this.socket.setTimeout(IDLE_TIMEOUT);

            return;
        }

        const message = this.session.decrypt(frame);
        if (message.length < 4) {
            throw new Error("Message is too short");
        }

        this.handleMessage(message.readUInt16BE(0), message.subarray(4, 4 + message.readUInt16BE(2)));
    }

    /**
     * @private
     * @param {number} type
     * @param {Buffer} encodedContent
     */
    handleMessage(type, encodedContent) {
        const name = MESSAGE_NAMES.get(type);

        if (name === undefined) {
            this.log("trace", `Ignoring message of type ${type}`);

            return;
        }

        const protobufName = MESSAGES[name][1];
        const content = protobufName ? Protobufs[`decode${protobufName}`](encodedContent) : {};

        this.emit("message", name, content);
    }

    /**
     * @public
     * @param {string} name
     * @param {object} [content]
     */
    send(name, content) {
        if ((this.session === undefined && !this.isPlaintext) || this.socket.destroyed || this.socket.writableEnded) {
            return;
        }

        if (this.socket.writableLength > MAX_OUTSTANDING_BYTES) {
            this.log("warn", `Closing the connection from ${this.address}, as it is too slow`);
            this.socket.destroy();

            return;
        }

        const [type, protobufName] = MESSAGES[name];
        const payload = protobufName ? Protobufs[`encode${protobufName}`](content ?? {}) : Buffer.alloc(0);

        if (this.isPlaintext) {
            this.socket.write(Buffer.concat([
                Buffer.from([PLAINTEXT_FRAME_INDICATOR, ...encodeVarint(payload.length), ...encodeVarint(type)]),
                payload
            ]));

            return;
        }

        const header = Buffer.alloc(4);

        header.writeUInt16BE(type, 0);
        header.writeUInt16BE(payload.length, 2);

        this.writeFrame(this.session.encrypt(Buffer.concat([header, payload])));
    }

    /**
     * @private
     * @param {Buffer} content
     */
    writeFrame(content) {
        const header = Buffer.from([FRAME_INDICATOR, 0, 0]);
        header.writeUInt16BE(content.length, 1);

        this.socket.write(Buffer.concat([header, content]));
    }

    /**
     * @public
     */
    close() {
        this.socket.destroy();
    }
}

module.exports = ESPHomeConnection;
