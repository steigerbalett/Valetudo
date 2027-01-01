const ESPHomeConnection = require("./ESPHomeConnection");
const EventEmitter = require("events").EventEmitter;
const net = require("net");
const NoiseSession = require("./NoiseSession");

const MAX_CONNECTIONS = 5;
const KEY_CHANGE_DELAY = 200;

/**
 * The server's side of the ESPHome native API, which is how Home Assistant talks to voice satellites.
 * Only the parts that are required for that exist here.
 *
 * The first client sets the encryption key. Until then, the only thing it gets is information about the device.
 * After that, only connections that are encrypted with that key are accepted.
 *
 * Emits "message" (name, content, connection), "statesRequested" (connection), "voiceClientChanged" and "keyChanged" (key)
 */
class ESPHomeServer extends EventEmitter {
    /**
     * @param {object} options
     * @param {number} options.port
     * @param {string} options.encryptionKey base64. Empty if there is none yet
     * @param {object} options.deviceInfo As defined for DeviceInfoResponse
     * @param {Array<[string, object]>} options.entities
     * @param {(level: string, message: string) => void} options.log
     */
    constructor(options) {
        super();

        this.port = options.port;
        /** @type {Buffer|undefined} */
        this.key = options.encryptionKey !== "" ? ESPHomeServer.PARSE_ENCRYPTION_KEY(options.encryptionKey) : undefined;
        this.deviceInfo = options.deviceInfo;
        this.entities = options.entities;
        this.log = options.log;

        /** @type {Set<ESPHomeConnection>} */
        this.connections = new Set();
        /** @type {ESPHomeConnection|undefined} */
        this.voiceClient = undefined;

        this.server = net.createServer((socket) => {
            this.handleConnection(socket);
        });
    }

    /**
     * @public
     * @returns {Promise<void>}
     */
    start() {
        return new Promise((resolve, reject) => {
            this.server.once("error", reject);
            this.server.listen(this.port, () => {
                this.server.off("error", reject);
                this.server.on("error", (err) => {
                    this.log("warn", `Server error: ${err.message}`);
                });

                resolve();
            });
        });
    }

    /**
     * @public
     * @returns {Promise<void>}
     */
    stop() {
        return new Promise(resolve => {
            this.server.close(() => {
                resolve();
            });
            this.connections.forEach(connection => {
                connection.close();
            });
        });
    }

    /**
     * @private
     * @param {import("net").Socket} socket
     */
    handleConnection(socket) {
        if (this.connections.size >= MAX_CONNECTIONS) {
            socket.destroy();

            return;
        }

        const connection = new ESPHomeConnection({
            socket: socket,
            key: this.key,
            name: this.deviceInfo.name,
            macAddress: this.deviceInfo.mac_address,
            log: this.log
        });

        this.connections.add(connection);

        connection.on("close", () => {
            this.connections.delete(connection);

            if (this.voiceClient === connection) {
                this.setVoiceClient(undefined);
            }
        });
        connection.on("message", (name, content) => {
            this.handleMessage(connection, name, content);
        });
    }

    /**
     * @private
     * @param {ESPHomeConnection} connection
     * @param {string} name
     * @param {any} content
     */
    handleMessage(connection, name, content) {
        switch (name) {
            case "HelloRequest":
                this.log("debug", `Connection from ${connection.address} by ${content.client_info}`);
                connection.send("HelloResponse", {
                    api_version_major: 1,
                    api_version_minor: 10,
                    server_info: "Valetudo",
                    name: this.deviceInfo.name
                });
                break;
            case "AuthenticationRequest":
                // There are no passwords. Knowing the encryption key is what counts
                connection.send("AuthenticationResponse", {});
                break;
            case "DisconnectRequest":
                connection.send("DisconnectResponse");
                connection.socket.end();
                break;
            case "PingRequest":
                connection.send("PingResponse");
                break;
            case "DeviceInfoRequest":
                connection.send("DeviceInfoResponse", {
                    ...this.deviceInfo,
                    api_encryption_supported: true,
                    api_encryption_provisionable: this.key === undefined
                });
                break;
            case "ListEntitiesRequest":
                this.entities.forEach(([type, entity]) => {
                    connection.send(type, entity);
                });
                connection.send("ListEntitiesDoneResponse");
                break;
            case "NoiseEncryptionSetKeyRequest":
                this.handleSetKey(connection, content.key);
                break;
            case "SubscribeStatesRequest":
                connection.wantsStates = true;
                this.emit("statesRequested", connection);
                break;
            case "SubscribeVoiceAssistantRequest":
                if (content.subscribe && connection.key !== undefined) {
                    this.setVoiceClient(connection);
                } else if (this.voiceClient === connection) {
                    this.setVoiceClient(undefined);
                }
                break;
            default:
                if (connection.key !== undefined) {
                    this.emit("message", name, content, connection);
                }
        }
    }

    /**
     * @private
     * @param {ESPHomeConnection} connection
     * @param {Uint8Array} [encodedKey] base64 as well. Empty if the device gets removed from Home Assistant
     */
    handleSetKey(connection, encodedKey) {
        let key;
        try {
            // Another client might have been faster
            if (connection.key !== this.key) {
                throw new Error("There already is a key");
            }

            if (encodedKey?.length > 0) {
                key = ESPHomeServer.PARSE_ENCRYPTION_KEY(Buffer.from(encodedKey).toString("latin1"));
            } else if (this.key === undefined) {
                throw new Error("There is no key to remove");
            }
        } catch (err) {
            this.log("warn", `Refused the encryption key from ${connection.address}: ${err.message}`);
            connection.send("NoiseEncryptionSetKeyResponse", {success: false});

            return;
        }

        this.key = key;
        this.log("info", `Encryption key was ${key !== undefined ? "set" : "removed"} by ${connection.address}`);
        this.emit("keyChanged", key?.toString("base64") ?? "");
        connection.send("NoiseEncryptionSetKeyResponse", {success: true});

        // Everyone has to connect again using the new key
        const outdatedConnections = [...this.connections];
        setTimeout(() => {
            outdatedConnections.forEach(outdatedConnection => {
                outdatedConnection.send("DisconnectRequest");
                outdatedConnection.socket.end();
            });
        }, KEY_CHANGE_DELAY);
    }

    /**
     * @private
     * @param {ESPHomeConnection|undefined} connection
     */
    setVoiceClient(connection) {
        this.voiceClient = connection;

        this.log("info", connection ? `Home Assistant connected from ${connection.address}` : "Home Assistant disconnected");
        this.emit("voiceClientChanged");
    }

    /**
     * @public
     * @returns {boolean}
     */
    hasVoiceClient() {
        return this.voiceClient !== undefined;
    }

    /**
     * @public
     * @returns {string|undefined}
     */
    getVoiceClientAddress() {
        return this.voiceClient?.address;
    }

    /**
     * @public
     * @param {string} name
     * @param {object} [content]
     */
    sendToVoiceClient(name, content) {
        this.voiceClient?.send(name, content);
    }

    /**
     * @public
     * @param {string} name
     * @param {object} content
     */
    broadcastState(name, content) {
        this.connections.forEach(connection => {
            if (connection.wantsStates) {
                connection.send(name, content);
            }
        });
    }

    /**
     * @public
     * @param {string} encodedKey base64
     * @returns {Buffer}
     */
    static PARSE_ENCRYPTION_KEY(encodedKey) {
        const key = Buffer.from(encodedKey, "base64");

        if (key.length !== NoiseSession.KEY_LENGTH || key.every(byte => {
            return byte === 0;
        })) {
            throw new Error("Invalid encryption key");
        }

        return key;
    }
}

ESPHomeServer.DEFAULT_PORT = 6053;

module.exports = ESPHomeServer;
