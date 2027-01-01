/*
    This runs in its own process, so that neither its memory and CPU usage nor any error in here can have an effect
    on Valetudo. It is started by the VoiceAssistantManager and does everything based on what it is told by it.
 */
const AudioPlayer = require("./AudioPlayer");
const AudioRecorder = require("./AudioRecorder");
const ESPHomeServer = require("./ESPHomeServer");
const fs = require("fs");
const HttpAgents = require("./HttpAgents");
const VoiceAssistant = require("./VoiceAssistant");
const WakeWordStore = require("./WakeWordStore");

const MAX_MEMORY = 200 * 1024 * 1024;
const MEMORY_CHECK_INTERVAL = 30 * 1000;

/** @type {VoiceAssistant|undefined} */
let assistant;
/** @type {AudioRecorder|undefined} */
let recorder;

/**
 * @param {object} message
 */
function sendToParent(message) {
    if (process.connected) {
        process.send(message, undefined, undefined, () => {
            /* intentional. Without the parent, this process will end anyway */
        });
    }
}

/**
 * @param {string} level
 * @param {string} message
 */
function log(level, message) {
    sendToParent({type: "log", level: level, message: message});
}

let isShuttingDown = false;
/**
 * Always ends with muted microphones
 *
 * @param {number} code
 */
function shutdown(code) {
    if (isShuttingDown) {
        return;
    }
    isShuttingDown = true;

    setTimeout(() => {
        process.exit(code);
    }, 3000);

    (assistant?.stop() ?? Promise.resolve()).catch(() => {
        /* intentional */
    }).finally(() => {
        process.exit(code);
    });
}

/**
 * @param {any} options
 * @returns {Promise<void>}
 */
async function start(options) {
    recorder = new AudioRecorder({
        gain: options.microphoneGain,
        log: log
    });

    const server = new ESPHomeServer({
        port: options.port,
        encryptionKey: options.encryptionKey,
        deviceInfo: {
            ...options.deviceInfo,
            voice_assistant_feature_flags: VoiceAssistant.FEATURE_FLAGS
        },
        entities: VoiceAssistant.GET_ENTITIES(),
        log: log
    });
    server.on("keyChanged", (key) => {
        sendToParent({type: "encryptionKey", encryptionKey: key});
    });

    const httpAgents = HttpAgents.create(() => {
        return server.getVoiceClientAddress();
    });

    assistant = new VoiceAssistant({
        server: server,
        recorder: recorder,
        player: new AudioPlayer({
            volume: options.settings.volume,
            muted: options.settings.speakerMuted,
            httpAgents: httpAgents,
            log: log
        }),
        wakeWordStore: new WakeWordStore({httpAgents: httpAgents, log: log}),
        settings: options.settings,
        suspended: options.suspended,
        onSettingsChanged: (settings) => {
            sendToParent({type: "settings", settings: settings});
        },
        log: log
    });

    await server.start();
    await assistant.start();

    log("info", `Waiting for Home Assistant on port ${options.port}`);
}

process.on("message", (/** @type {any} */ message) => {
    switch (message.type) {
        case "start":
            start(message.options).catch(err => {
                log("error", `Failed to start: ${err.message}`);
                shutdown(1);
            });
            break;
        case "stop":
            shutdown(0);
            break;
        case "suspend":
            assistant?.setSuspended(message.suspended);
            break;
        case "changeOptions":
            recorder?.setGain(message.microphoneGain);
            if (assistant) {
                assistant.settings.wakeSound = message.wakeSound;
            }
            break;
        case "testSpeaker":
            assistant?.testSpeaker();
            break;
        case "getStatus":
            sendToParent({type: "status", status: assistant?.getStatus()});
            break;
    }
});

process.on("disconnect", () => {
    shutdown(0);
});
process.on("SIGTERM", () => {
    shutdown(0);
});
process.on("SIGINT", () => {
    shutdown(0);
});
process.on("uncaughtException", (err) => {
    log("error", `Uncaught exception: ${err.stack}`);
    shutdown(1);
});
process.on("unhandledRejection", (/** @type {any} */ err) => {
    log("error", `Unhandled rejection: ${err?.stack ?? err}`);
    shutdown(1);
});

setInterval(() => {
    const usedMemory = process.memoryUsage.rss();

    if (usedMemory > MAX_MEMORY) {
        log("error", `Using too much memory (${Math.round(usedMemory / 1024 / 1024)} MiB)`);
        shutdown(1);
    }
}, MEMORY_CHECK_INTERVAL);

try {
    // If there is ever not enough memory, this should be the first thing to go
    fs.writeFileSync("/proc/self/oom_score_adj", "1000");
} catch (err) {
    /* intentional */
}
