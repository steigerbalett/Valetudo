const assert = require("node:assert");
const axios = require("axios").default;
const crypto = require("node:crypto");
const EventEmitter = require("node:events").EventEmitter;
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { describe, it } = require("node:test");

const ESPHomeServer = require("../../../lib/voice/ESPHomeServer");
const HttpAgents = require("../../../lib/voice/HttpAgents");
const MicroFrontend = require("../../../lib/voice/MicroFrontend");
const NoiseCipher = require("../../../lib/voice/NoiseCipher");
const Protobufs = require("../../../lib/voice/generated/esphome_protobufs");
const TfLiteModel = require("../../../lib/voice/TfLiteModel");
const VoiceAssistant = require("../../../lib/voice/VoiceAssistant");
const WakeWordStore = require("../../../lib/voice/WakeWordStore");
const WavParser = require("../../../lib/voice/WavParser");

const SAMPLE_RATE = MicroFrontend.SAMPLE_RATE;
const noLog = () => {
    /* intentional */
};

/**
 * @returns {Int16Array} "Okay Nabu" with some silence around it
 */
function getRecording() {
    const samples = new WavParser().push(fs.readFileSync(path.join(__dirname, "okay_nabu.wav")));
    const output = new Int16Array(samples.length / 2 + 2 * SAMPLE_RATE);

    for (let i = 0; i < samples.length / 2; i++) {
        output[SAMPLE_RATE + i] = samples.readInt16LE(i * 2);
    }

    return output;
}

/**
 * @param {string} id
 * @param {Int16Array} samples
 * @returns {Promise<boolean>}
 */
async function isDetected(id, samples) {
    const detector = await new WakeWordStore({log: noLog}).createDetector(id);
    let result = false;

    new MicroFrontend().process(samples, (features) => {
        result = detector.process(features) || result;
    });

    return result;
}

describe("Wake words", () => {
    it("Should only detect the right one", async () => {
        const recording = getRecording();

        assert.deepStrictEqual(await Promise.all(["okay_nabu", "hey_jarvis", "hey_mycroft", "alexa"].map(id => {
            return isDetected(id, recording);
        })), [true, false, false, false]);
    });

    it("Should not detect anything in silence", async () => {
        assert.strictEqual(await isDetected("okay_nabu", new Int16Array(3 * SAMPLE_RATE)), false);
    });

    it("Should refuse other files", () => {
        assert.throws(() => {
            return new TfLiteModel(Buffer.from("something else"));
        });
    });

    it("Should offer the ones of Home Assistant", () => {
        const store = new WakeWordStore({log: noLog});

        store.setExternal([
            {id: "custom", wake_word: "Custom", model_type: "micro", url: "http://127.0.0.1/custom.json"},
            {id: "other", wake_word: "Other", model_type: "openWakeWord", url: "http://127.0.0.1/other.json"},
            {id: "alexa", wake_word: "Not Alexa", model_type: "micro", url: "http://127.0.0.1/alexa.json"}
        ]);

        assert.deepStrictEqual(store.getAvailable().map(wakeWord => {
            return wakeWord.wakeWord;
        }), ["Okay Nabu", "Hey Jarvis", "Hey Mycroft", "Alexa", "Custom"]);
    });
});

describe("HttpAgents", () => {
    it("Should find Home Assistant even if its name is unknown", async () => {
        const server = http.createServer((req, res) => {
            res.end(req.headers.host);
        });
        await new Promise(resolve => {
            server.listen(0, "127.0.0.1", () => {
                resolve();
            });
        });
        const get = (address) => {
            return axios.get(`http://homeassistant.invalid:${server.address()["port"]}`, {
                proxy: false,
                ...HttpAgents.create(() => {
                    return address;
                })
            });
        };

        try {
            assert.match((await get("127.0.0.1")).data, /^homeassistant\.invalid:/);
            await assert.rejects(get(undefined));
        } finally {
            server.close();
        }
    });
});

describe("WavParser", () => {
    it("Should handle headers that arrive in parts", () => {
        const file = fs.readFileSync(path.join(__dirname, "okay_nabu.wav"));
        file.writeUInt32LE(0xffffffff, file.indexOf("data") + 4);

        const parser = new WavParser();
        const output = [];
        for (let i = 0; i < file.length; i += 7) {
            output.push(parser.push(file.subarray(i, i + 7)) ?? Buffer.alloc(0));
        }

        assert.deepStrictEqual(parser.format, {channels: 1, sampleRate: 16000});
        assert.ok(Buffer.concat(output).equals(file.subarray(file.indexOf("data") + 8)));
    });

    it("Should refuse other files", () => {
        assert.throws(() => {
            new WavParser().push(Buffer.from("ID3 and so on and so on"));
        });
    });
});

/**
 * The other side of the connection
 */
class Client {
    constructor(port, key) {
        this.key = key;
        this.buffer = Buffer.alloc(0);
        this.socket = net.connect(port, "127.0.0.1");
        this.socket.on("data", data => {
            this.buffer = Buffer.concat([this.buffer, data]);
            this.wake?.();
        });
    }

    async readFrame() {
        while (this.buffer.length < 3 || this.buffer.length < 3 + this.buffer.readUInt16BE(1)) {
            await new Promise(resolve => {
                this.wake = resolve;
            });
        }

        const frame = this.buffer.subarray(3, 3 + this.buffer.readUInt16BE(1));
        this.buffer = this.buffer.subarray(3 + frame.length);

        return frame;
    }

    writeFrame(content) {
        this.socket.write(Buffer.concat([Buffer.from([1, content.length >> 8, content.length & 0xff]), content]));
    }

    async connect() {
        const sha256 = (...data) => {
            return crypto.createHash("sha256").update(Buffer.concat(data)).digest();
        };
        const hkdf = (chainingKey, input) => {
            const output = Buffer.from(crypto.hkdfSync("sha256", input, chainingKey, Buffer.alloc(0), 96));

            return [output.subarray(0, 32), output.subarray(32, 64), output.subarray(64)];
        };
        const {publicKey, privateKey} = crypto.generateKeyPairSync("x25519");
        const spki = publicKey.export({type: "spki", format: "der"});

        const name = sha256(Buffer.from("Noise_NNpsk0_25519_ChaChaPoly_SHA256"));
        let hash = sha256(name, Buffer.from("NoiseAPIInit\0\0"));
        let [chainingKey, pskHash, key] = hkdf(name, this.key);
        hash = sha256(hash, pskHash);
        hash = sha256(hash, spki.subarray(-32));
        [chainingKey, key] = hkdf(chainingKey, spki.subarray(-32));
        const payload = new NoiseCipher(key).encrypt(Buffer.alloc(0), hash);
        hash = sha256(hash, payload);

        this.writeFrame(Buffer.alloc(0));
        this.writeFrame(Buffer.concat([Buffer.from([0]), spki.subarray(-32), payload]));

        this.hello = await this.readFrame();
        const response = await this.readFrame();
        if (response[0] !== 0) {
            throw new Error(response.subarray(1).toString());
        }

        const remoteKey = response.subarray(1, 33);
        hash = sha256(hash, remoteKey);
        [chainingKey] = hkdf(chainingKey, remoteKey);
        [chainingKey, key] = hkdf(chainingKey, crypto.diffieHellman({
            privateKey: privateKey,
            publicKey: crypto.createPublicKey({key: Buffer.concat([spki.subarray(0, -32), remoteKey]), type: "spki", format: "der"})
        }));
        new NoiseCipher(key).decrypt(response.subarray(33), hash);

        const [sendKey, receiveKey] = hkdf(chainingKey, Buffer.alloc(0));
        this.sendCipher = new NoiseCipher(sendKey);
        this.receiveCipher = new NoiseCipher(receiveKey);
    }

    send(type, content = Buffer.alloc(0)) {
        this.writeFrame(this.sendCipher.encrypt(Buffer.concat([
            Buffer.from([type >> 8, type & 0xff, content.length >> 8, content.length & 0xff]),
            content
        ])));
    }

    async receive() {
        const message = this.receiveCipher.decrypt(await this.readFrame());

        return {type: message.readUInt16BE(0), content: message.subarray(4)};
    }
}

describe("ESPHomeServer", () => {
    /**
     * @param {(port: number, key: Buffer, server: ESPHomeServer) => Promise<void>} run
     * @param {string} [key]
     */
    async function withServer(run, key = crypto.randomBytes(32).toString("base64")) {
        const server = new ESPHomeServer({
            port: 0,
            encryptionKey: key,
            deviceInfo: {name: "valetudo-test", mac_address: "02:00:00:00:00:01"},
            entities: VoiceAssistant.GET_ENTITIES(),
            log: noLog
        });

        await server.start();
        try {
            await run(server.server.address()["port"], Buffer.from(key, "base64"), server);
        } finally {
            await server.stop();
        }
    }

    it("Should talk to a client with the right key", async () => {
        await withServer(async (port, key) => {
            const client = new Client(port, key);
            await client.connect();

            assert.strictEqual(client.hello.toString(), "\x01valetudo-test\x00020000000001\0");

            client.send(9);
            const deviceInfo = await client.receive();
            assert.strictEqual(deviceInfo.type, 10);
            assert.strictEqual(Protobufs.decodeDeviceInfoResponse(deviceInfo.content).name, "valetudo-test");

            client.send(11);
            assert.deepStrictEqual([(await client.receive()).type, (await client.receive()).type, (await client.receive()).type], [63, 17, 19]);
        });
    });

    it("Should refuse a client with a different key", async () => {
        await withServer(async (port) => {
            await assert.rejects(new Client(port, crypto.randomBytes(32)).connect(), /Handshake MAC failure/);
        });
    });

    it("Should tell clients without encryption to use it", async () => {
        await withServer(async (port) => {
            const client = new Client(port);
            client.socket.write(Buffer.from([0, 0, 1]));

            assert.match((await client.readFrame()).toString(), /Encryption is required/);
        });
    });

    it("Should let the first client set the key", async () => {
        const newKey = crypto.randomBytes(32);
        const keyMessage = Buffer.concat([Buffer.from([0x0a, 44]), Buffer.from(newKey.toString("base64"))]);

        await withServer(async (port, _, server) => {
            const keys = [];
            server.on("keyChanged", key => {
                keys.push(key);
            });

            const client = new Client(port, Buffer.alloc(32));
            await client.connect();
            client.send(9);
            const deviceInfo = Protobufs.decodeDeviceInfoResponse((await client.receive()).content);
            assert.deepStrictEqual([deviceInfo.api_encryption_supported, deviceInfo.api_encryption_provisionable], [true, true]);

            client.send(124, Buffer.from([0x0a, 2, 0x41, 0x41]));
            assert.strictEqual(Protobufs.decodeNoiseEncryptionSetKeyResponse((await client.receive()).content).success, false);
            client.send(124, keyMessage);
            assert.strictEqual(Protobufs.decodeNoiseEncryptionSetKeyResponse((await client.receive()).content).success, true);
            // The second one is too late
            client.send(124, keyMessage);
            assert.strictEqual(Protobufs.decodeNoiseEncryptionSetKeyResponse((await client.receive()).content).success, false);
            assert.deepStrictEqual(keys, [newKey.toString("base64")]);

            await assert.rejects(new Client(port, Buffer.alloc(32)).connect(), /Handshake MAC failure/);

            const nextClient = new Client(port, newKey);
            await nextClient.connect();
            nextClient.send(124);
            assert.strictEqual(Protobufs.decodeNoiseEncryptionSetKeyResponse((await nextClient.receive()).content).success, true);
            assert.deepStrictEqual(keys, [newKey.toString("base64"), ""]);
        }, "");
    });

    it("Should only tell clients without encryption about the device", async () => {
        await withServer(async (port, _, server) => {
            const messages = [];
            server.on("message", name => {
                messages.push(name);
            });

            const client = new Client(port);
            const received = new Promise(resolve => {
                client.socket.once("data", resolve);
            });
            // Subscribe to the voice assistant, switch on and device info, with the last one arriving in parts
            client.socket.write(Buffer.from([0, 2, 89, 0x08, 1, 0, 7, 33, 0x0d, 2, 0, 0, 0, 0x10, 1, 0]));
            setTimeout(() => {
                client.socket.write(Buffer.from([0, 9]));
            }, 20);

            const response = await received;
            assert.deepStrictEqual([response[0], response[2]], [0, 10]);
            assert.strictEqual(Protobufs.decodeDeviceInfoResponse(response.subarray(3)).name, "valetudo-test");
            assert.strictEqual(server.hasVoiceClient(), false);
            assert.deepStrictEqual(messages, []);
        }, "");
    });
});

describe("VoiceAssistant", () => {
    /**
     * @param {object} [settings]
     */
    async function setup(settings) {
        const sent = [];
        const played = [];
        const server = Object.assign(new EventEmitter(), {
            isConnected: true,
            hasVoiceClient: () => {
                return server.isConnected;
            },
            sendToVoiceClient: (name, content) => {
                sent.push([name, content]);
            },
            broadcastState: noLog
        });
        const recorder = Object.assign(new EventEmitter(), {
            isActive: false,
            isRecording: () => {
                return recorder.isActive;
            },
            start: () => {
                recorder.isActive = true;
            },
            stop: async () => {
                recorder.isActive = false;
            },
            getLevel: () => {
                return 0;
            }
        });
        const player = {
            play: async (items) => {
                played.push(...items);

                return true;
            },
            stop: noLog
        };
        const assistant = new VoiceAssistant({
            //@ts-ignore
            server: server,
            //@ts-ignore
            recorder: recorder,
            //@ts-ignore
            player: player,
            wakeWordStore: new WakeWordStore({log: noLog}),
            settings: {
                activeWakeWords: ["okay_nabu"],
                microphoneMuted: false,
                speakerMuted: false,
                volume: 1,
                wakeSound: false,
                ...settings
            },
            suspended: false,
            onSettingsChanged: noLog,
            log: noLog
        });
        await assistant.start();

        return {
            assistant: assistant,
            server: server,
            recorder: recorder,
            sent: sent,
            played: played,
            say: () => {
                const recording = getRecording();

                for (let i = 0; i < recording.length; i += 640) {
                    recorder.emit("audio", recording.slice(i, i + 640));
                }
            },
            event: (type, data = {}) => {
                server.emit("message", "VoiceAssistantEventResponse", {
                    event_type: type,
                    data: Object.entries(data).map(([name, value]) => {
                        return {name: name, value: value};
                    })
                });
            }
        };
    }

    it("Should only send audio after the wake word and until the end of the sentence", async () => {
        const {assistant, server, recorder, sent, played, say, event} = await setup();

        recorder.emit("audio", new Int16Array(SAMPLE_RATE));
        assert.deepStrictEqual(sent, []);

        say();
        assert.deepStrictEqual(sent, [["VoiceAssistantRequest", {start: true, flags: 1, wake_word_phrase: "Okay Nabu"}]]);

        server.emit("message", "VoiceAssistantResponse", {port: 0});
        event(1);
        const audio = sent.slice(1);
        assert.ok(audio.length > 0 && audio.every(([name]) => {
            return name === "VoiceAssistantAudio";
        }));

        event(12);
        sent.length = 0;
        recorder.emit("audio", new Int16Array(640));
        assert.deepStrictEqual(sent, []);
        assert.strictEqual(assistant.getStatus().phase, "processing");

        event(8, {url: "http://127.0.0.1/reply.wav"});
        event(2);
        await new Promise(setImmediate);
        assert.deepStrictEqual(played, [{url: "http://127.0.0.1/reply.wav"}]);
        assert.deepStrictEqual(sent, [["VoiceAssistantAnnounceFinished", {success: true}]]);
        assert.strictEqual(assistant.getStatus().phase, "idle");

        await assistant.stop();
    });

    it("Should stop listening when suspended or muted", async () => {
        const {assistant, server, recorder, sent, say} = await setup();

        say();
        assistant.setSuspended(true);
        assert.strictEqual(recorder.isActive, false);
        assert.deepStrictEqual(sent.at(-1), ["VoiceAssistantRequest", {start: false}]);

        assistant.setSuspended(false);
        assert.strictEqual(recorder.isActive, true);

        server.emit("message", "SwitchCommandRequest", {key: 2, state: true});
        assert.strictEqual(recorder.isActive, false);

        await assistant.stop();
    });

    it("Should stay silent if a different device answers", async () => {
        const {assistant, played, say, event} = await setup();

        say();
        event(0, {code: "duplicate_wake_up_detected"});
        assert.deepStrictEqual(played, []);
        assert.strictEqual(assistant.getStatus().phase, "idle");

        await assistant.stop();
    });

    it("Should signal a missing connection", async () => {
        const {assistant, server, sent, played, say} = await setup();

        server.isConnected = false;
        say();
        assert.deepStrictEqual(sent, []);
        assert.strictEqual(played.length, 1);

        await assistant.stop();
    });

    it("Should only accept known wake words", async () => {
        const {assistant, server, sent} = await setup();

        server.emit("message", "VoiceAssistantSetConfiguration", {active_wake_words: ["alexa", "alexa", "unknown", "hey_jarvis", "okay_nabu"]});
        server.emit("message", "VoiceAssistantConfigurationRequest", {});

        const [name, configuration] = sent.at(-1);
        assert.strictEqual(name, "VoiceAssistantConfigurationResponse");
        assert.deepStrictEqual(configuration.active_wake_words, ["alexa", "hey_jarvis"]);
        assert.strictEqual(configuration.max_active_wake_words, 2);

        await assistant.stop();
    });
});
