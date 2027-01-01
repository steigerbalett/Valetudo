const AudioPlayer = require("./AudioPlayer");
const MicroFrontend = require("./MicroFrontend");
const Tones = require("./Tones");
const WakeWordStore = require("./WakeWordStore");

const MAX_ACTIVE_WAKE_WORDS = 2;
const FOLLOW_UP_DELAY = 250;
const START_TIMEOUT = 10 * 1000;
const LISTENING_TIMEOUT = 45 * 1000;
const PROCESSING_TIMEOUT = 120 * 1000;
const TIMER_RING_DURATION = 2 * 60 * 1000;
const TIMER_RING_PAUSE = 1500;
const MAX_PENDING_SAMPLES = 10 * MicroFrontend.SAMPLE_RATE;
const VOLUME_STEP = 0.1;
const REQUEST_FLAG_USE_VAD = 1;

const MEDIA_PLAYER_KEY = 1;
const MUTE_SWITCH_KEY = 2;

const EVENT = Object.freeze({
    ERROR: 0,
    RUN_START: 1,
    RUN_END: 2,
    STT_END: 4,
    INTENT_END: 6,
    TTS_END: 8,
    STT_VAD_END: 12,
    INTENT_PROGRESS: 100
});
const TIMER_EVENT_FINISHED = 3;

const MEDIA_COMMAND = Object.freeze({
    PAUSE: 1,
    STOP: 2,
    MUTE: 3,
    UNMUTE: 4,
    VOLUME_UP: 6,
    VOLUME_DOWN: 7
});
const MEDIA_STATE = Object.freeze({
    IDLE: 1,
    PLAYING: 2
});
/** VOLUME_SET, VOLUME_MUTE, PLAY_MEDIA, VOLUME_STEP, STOP, BROWSE_MEDIA, MEDIA_ANNOUNCE */
const MEDIA_PLAYER_FEATURES = (1 << 2) | (1 << 3) | (1 << 9) | (1 << 10) | (1 << 12) | (1 << 17) | (1 << 20);

const PHASE = Object.freeze({
    /** Waiting for the wake word */
    IDLE: "idle",
    /** Everything that is recorded gets sent to Home Assistant */
    LISTENING: "listening",
    /** Home Assistant is thinking */
    PROCESSING: "processing",
    /** The reply is being played */
    REPLYING: "replying",
    ANNOUNCING: "announcing",
    /** A timer is done */
    RINGING: "ringing"
});

/**
 * @typedef {object} Run A single request to Home Assistant, from the wake word up to the end of the reply
 * @property {string} wakeWord Home Assistant uses this to select the assistant
 * @property {boolean} isAccepted
 * @property {boolean} isStarted
 * @property {boolean} isEnded
 * @property {boolean} isPlaying
 * @property {boolean} hasPlayed
 * @property {boolean} shouldContinue
 * @property {string} [replyUrl]
 * @property {Array<Int16Array>} pendingAudio
 */

/**
 * @typedef {object} VoiceSettings
 * @property {Array<string>} activeWakeWords
 * @property {boolean} microphoneMuted
 * @property {boolean} wakeSound
 * @property {number} volume 0-1
 * @property {boolean} speakerMuted
 */

/**
 * Connects the microphones, the speaker and Home Assistant.
 * Nothing that is recorded gets sent anywhere unless a wake word was detected or Home Assistant asked a question
 */
class VoiceAssistant {
    /**
     * @param {object} options
     * @param {import("./ESPHomeServer")} options.server
     * @param {import("./AudioRecorder")} options.recorder
     * @param {import("./AudioPlayer")} options.player
     * @param {WakeWordStore} options.wakeWordStore
     * @param {VoiceSettings} options.settings
     * @param {boolean} options.suspended
     * @param {(settings: VoiceSettings) => void} options.onSettingsChanged
     * @param {(level: string, message: string) => void} options.log
     */
    constructor(options) {
        this.server = options.server;
        this.recorder = options.recorder;
        this.player = options.player;
        this.wakeWordStore = options.wakeWordStore;
        this.settings = options.settings;
        this.suspended = options.suspended;
        this.onSettingsChanged = options.onSettingsChanged;
        this.log = options.log;

        this.phase = PHASE.IDLE;
        this.isMediaPlaying = false;
        /** @type {Run|undefined} */
        this.run = undefined;
        this.hasPendingTimer = false;
        this.lastWakeWord = undefined;

        this.frontend = new MicroFrontend();
        /** @type {Array<import("./WakeWordDetector")>} */
        this.wakeWordDetectors = [];
        this.stopWordDetector = WakeWordStore.CREATE_STOP_WORD_DETECTOR();
        this.wakeWordLoadCounter = 0;

        this.recorder.on("audio", (samples) => {
            this.handleAudio(samples);
        });
        this.server.on("message", (name, content) => {
            this.handleMessage(name, content);
        });
        this.server.on("statesRequested", (connection) => {
            connection.send("MediaPlayerStateResponse", this.getMediaPlayerState());
            connection.send("SwitchStateResponse", this.getMuteSwitchState());
        });
        this.server.on("voiceClientChanged", () => {
            if (!this.server.hasVoiceClient() && this.run && !this.run.isPlaying) {
                this.endRun();
            }
        });
    }

    /**
     * @public
     * @returns {Promise<void>}
     */
    async start() {
        await this.loadWakeWords();
        this.updateRecorder();
    }

    /**
     * @public
     * @returns {Promise<void>}
     */
    async stop() {
        clearTimeout(this.watchdog);
        this.player.stop();

        await this.recorder.stop();
    }

    /**
     * Used while the robot is too loud to understand anything
     *
     * @public
     * @param {boolean} suspended
     */
    setSuspended(suspended) {
        this.suspended = suspended;
        this.updateRecorder();
    }

    /**
     * @public
     * @returns {Promise<void>}
     */
    async testSpeaker() {
        if (this.phase === PHASE.IDLE) {
            this.stopMedia();
            await this.player.play([{samples: Tones.TEST()}]);
        }
    }

    /**
     * @public
     */
    getStatus() {
        return {
            connected: this.server.hasVoiceClient(),
            phase: this.phase,
            recording: this.recorder.isRecording(),
            suspended: this.suspended,
            microphoneMuted: this.settings.microphoneMuted,
            microphoneLevel: this.recorder.getLevel(),
            activeWakeWords: this.wakeWordDetectors.map(detector => {
                return detector.definition.wakeWord;
            }),
            lastWakeWord: this.lastWakeWord
        };
    }

    /**
     * @private
     */
    updateRecorder() {
        if (this.settings.microphoneMuted || this.suspended) {
            this.recorder.stop().catch(() => {
                /* intentional */
            });

            if (this.phase === PHASE.LISTENING) {
                this.abortRun();
            }
        } else if (!this.recorder.isRecording()) {
            this.resetDetectors();
            this.frontend.reset();
            this.recorder.start();
        }
    }

    /**
     * @private
     * @returns {Promise<void>}
     */
    async loadWakeWords() {
        const load = ++this.wakeWordLoadCounter;
        const detectors = [];

        for (const id of new Set(this.settings.activeWakeWords.slice(0, MAX_ACTIVE_WAKE_WORDS))) {
            const current = this.wakeWordDetectors.find(detector => {
                return detector.definition.id === id;
            });

            try {
                detectors.push(current ?? await this.wakeWordStore.createDetector(id));
            } catch (err) {
                // The custom ones are only available once Home Assistant has connected
                this.log("info", `Wake word ${id} is currently not available: ${err.message}`);
            }
        }

        if (load === this.wakeWordLoadCounter) {
            this.wakeWordDetectors = detectors;
        }
    }

    /**
     * @private
     */
    resetDetectors() {
        [...this.wakeWordDetectors, this.stopWordDetector].forEach(detector => {
            detector.reset();
        });
    }

    /**
     * @private
     * @param {string} phase
     */
    setPhase(phase) {
        if (this.phase !== phase) {
            this.phase = phase;

            this.resetDetectors();
            this.server.broadcastState("MediaPlayerStateResponse", this.getMediaPlayerState());
        }
    }

    /**
     * @private
     * @param {object} changes
     */
    changeSettings(changes) {
        Object.assign(this.settings, changes);

        this.player.volume = this.settings.volume;
        this.player.muted = this.settings.speakerMuted;

        this.onSettingsChanged(this.settings);
        this.server.broadcastState("MediaPlayerStateResponse", this.getMediaPlayerState());
        this.server.broadcastState("SwitchStateResponse", this.getMuteSwitchState());
    }

    /**
     * @private
     * @param {Int16Array} samples
     */
    handleAudio(samples) {
        if (this.phase === PHASE.LISTENING) {
            if (this.run.isAccepted) {
                this.sendAudio(samples);
            } else if (this.run.pendingAudio.length * samples.length < MAX_PENDING_SAMPLES) {
                this.run.pendingAudio.push(samples);
            }
        }

        this.frontend.process(samples, (features) => {
            const canWake = this.phase === PHASE.IDLE || this.phase === PHASE.RINGING;
            const canStop = [PHASE.REPLYING, PHASE.ANNOUNCING, PHASE.RINGING].includes(this.phase) || this.isMediaPlaying;

            if (canStop && this.stopWordDetector.process(features)) {
                this.log("info", "Stopped by voice");
                this.resetDetectors();
                this.stopPlayback();

                return;
            }

            if (canWake) {
                // All of them always have to hear everything
                const detected = this.wakeWordDetectors.filter(detector => {
                    return detector.process(features);
                });

                if (detected.length > 0) {
                    this.handleWakeWord(detected[0].definition.wakeWord);
                }
            }
        });
    }

    /**
     * @private
     * @param {Int16Array} samples
     */
    sendAudio(samples) {
        this.server.sendToVoiceClient("VoiceAssistantAudio", {
            data: new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength)
        });
    }

    /**
     * @private
     * @param {string} wakeWord
     */
    handleWakeWord(wakeWord) {
        this.log("info", `Detected the wake word ${wakeWord}`);
        this.lastWakeWord = {
            wakeWord: wakeWord,
            timestamp: new Date().toISOString()
        };
        this.resetDetectors();

        if (this.phase === PHASE.RINGING) {
            this.stopPlayback();
        } else {
            this.startRun(wakeWord);
        }
    }

    /**
     * @private
     * @param {string} wakeWord
     */
    startRun(wakeWord) {
        this.stopMedia();

        if (!this.server.hasVoiceClient()) {
            this.log("warn", "Home Assistant isn't connected");
            this.player.play([{samples: Tones.ERROR()}]);

            return;
        }

        this.run = {
            wakeWord: wakeWord,
            isAccepted: false,
            isStarted: false,
            isEnded: false,
            isPlaying: false,
            hasPlayed: false,
            shouldContinue: false,
            pendingAudio: []
        };
        this.setPhase(PHASE.LISTENING);
        this.startWatchdog(START_TIMEOUT);

        this.server.sendToVoiceClient("VoiceAssistantRequest", {
            start: true,
            flags: REQUEST_FLAG_USE_VAD,
            wake_word_phrase: wakeWord
        });

        if (this.settings.wakeSound) {
            // Without waiting for it, as it should be possible to just continue speaking
            this.player.play([{samples: Tones.LISTENING()}]);
        }
    }

    /**
     * @private
     * @param {number} timeout
     */
    startWatchdog(timeout) {
        clearTimeout(this.watchdog);
        this.watchdog = setTimeout(() => {
            this.log("warn", "No answer from Home Assistant");
            this.abortRun();
            this.player.play([{samples: Tones.ERROR()}]);
        }, timeout);
    }

    /**
     * @private
     */
    abortRun() {
        if (this.run) {
            this.server.sendToVoiceClient("VoiceAssistantRequest", {start: false});
            this.run.shouldContinue = false;
            this.endRun();
        }
    }

    /**
     * @private
     */
    endRun() {
        const run = this.run;

        clearTimeout(this.watchdog);
        this.run = undefined;
        this.setPhase(PHASE.IDLE);

        if (run.shouldContinue) {
            this.scheduleFollowUp(run.wakeWord);
        } else if (this.hasPendingTimer) {
            this.ring();
        }
    }

    /**
     * Listens to the answer to a question. The delay is for the echo of the last word
     *
     * @private
     * @param {string} wakeWord
     */
    scheduleFollowUp(wakeWord) {
        setTimeout(() => {
            if (this.phase === PHASE.IDLE && this.recorder.isRecording() && this.server.hasVoiceClient()) {
                this.startRun(wakeWord);
            }
        }, FOLLOW_UP_DELAY);
    }

    /**
     * @private
     */
    stopMedia() {
        if (this.isMediaPlaying) {
            this.isMediaPlaying = false;
            this.player.stop();
            this.server.broadcastState("MediaPlayerStateResponse", this.getMediaPlayerState());
        }
    }

    /**
     * @private
     */
    stopPlayback() {
        if (this.run) {
            this.run.shouldContinue = false;
        }
        this.hasPendingTimer = false;
        this.isRinging = false;
        this.stopMedia();
        this.player.stop();

        if (this.phase === PHASE.RINGING) {
            this.setPhase(PHASE.IDLE);
        }
    }

    /**
     * @private
     * @param {string} name
     * @param {any} content
     */
    handleMessage(name, content) {
        switch (name) {
            case "VoiceAssistantResponse":
                this.handleRunResponse(content);
                break;
            case "VoiceAssistantEventResponse":
                this.handleRunEvent(content.event_type ?? 0, Object.fromEntries((content.data ?? []).map(entry => {
                    return [entry.name, entry.value];
                })));
                break;
            case "VoiceAssistantTimerEventResponse":
                if (content.event_type === TIMER_EVENT_FINISHED) {
                    this.hasPendingTimer = true;

                    if (this.phase === PHASE.IDLE) {
                        this.ring();
                    }
                }
                break;
            case "VoiceAssistantAnnounceRequest":
                this.announce(
                    [content.preannounce_media_id, content.media_id],
                    content.start_conversation === true
                );
                break;
            case "VoiceAssistantConfigurationRequest":
                this.wakeWordStore.setExternal(content.external_wake_words ?? []);
                this.sendConfiguration();
                this.loadWakeWords();
                break;
            case "VoiceAssistantSetConfiguration":
                this.setActiveWakeWords(content.active_wake_words ?? []);
                break;
            case "MediaPlayerCommandRequest":
                this.handleMediaPlayerCommand(content);
                break;
            case "SwitchCommandRequest":
                if (content.key === MUTE_SWITCH_KEY) {
                    this.changeSettings({microphoneMuted: content.state === true});
                    this.updateRecorder();
                }
                break;
        }
    }

    /**
     * @private
     * @param {any} response
     */
    handleRunResponse(response) {
        if (!this.run || this.run.isAccepted) {
            return;
        }

        if (response.error) {
            this.log("warn", "Home Assistant refused the request");
            this.endRun();
            this.player.play([{samples: Tones.ERROR()}]);

            return;
        }

        this.run.isAccepted = true;
        this.startWatchdog(LISTENING_TIMEOUT);

        this.run.pendingAudio.forEach(samples => {
            this.sendAudio(samples);
        });
        this.run.pendingAudio = [];
    }

    /**
     * @private
     * @param {number} type
     * @param {Object<string, string>} data
     */
    handleRunEvent(type, data) {
        const run = this.run;

        if (!run || (!run.isStarted && ![EVENT.RUN_START, EVENT.ERROR].includes(type))) {
            return; // Belongs to a previous run that is already done
        }

        switch (type) {
            case EVENT.RUN_START:
                run.isStarted = true;
                run.replyUrl = data.url;
                break;
            case EVENT.STT_VAD_END:
            case EVENT.STT_END:
                if (this.phase === PHASE.LISTENING) {
                    this.setPhase(PHASE.PROCESSING);
                    this.startWatchdog(PROCESSING_TIMEOUT);
                }
                break;
            case EVENT.INTENT_PROGRESS:
                if (data.tts_start_streaming === "1") {
                    this.playReply();
                }
                break;
            case EVENT.INTENT_END:
                run.shouldContinue = data.continue_conversation === "1";
                break;
            case EVENT.TTS_END:
                run.replyUrl = data.url;
                this.playReply();
                break;
            case EVENT.RUN_END:
                run.isEnded = true;

                if (!run.isPlaying) {
                    this.endRun();
                }
                break;
            case EVENT.ERROR:
                run.shouldContinue = false;
                this.player.stop();
                this.endRun();

                // That's the one if a different device has also heard the wake word, and is now responsible
                if (data.code !== "duplicate_wake_up_detected") {
                    this.log("warn", `Home Assistant reported an error: ${data.code} ${data.message}`);
                    this.player.play([{samples: Tones.ERROR()}]);
                }
                break;
        }
    }

    /**
     * @private
     * @returns {Promise<void>}
     */
    async playReply() {
        const run = this.run;

        if (!run.replyUrl || run.hasPlayed) {
            return;
        }

        run.hasPlayed = true;
        run.isPlaying = true;
        clearTimeout(this.watchdog);
        this.setPhase(PHASE.REPLYING);

        await this.player.play([{url: run.replyUrl}]);

        run.isPlaying = false;
        this.server.sendToVoiceClient("VoiceAssistantAnnounceFinished", {success: true});

        if (this.run === run) {
            if (run.isEnded || !this.server.hasVoiceClient()) {
                this.endRun();
            } else {
                this.startWatchdog(START_TIMEOUT);
            }
        }
    }

    /**
     * @private
     * @param {Array<string|undefined>} urls
     * @param {boolean} startConversation
     * @returns {Promise<void>}
     */
    async announce(urls, startConversation) {
        this.stopPlayback();
        if (this.run) {
            this.abortRun();
        }

        const announcement = {};
        this.announcement = announcement;
        this.setPhase(PHASE.ANNOUNCING);

        const success = await this.player.play(urls.filter(url => {
            return url;
        }).map(url => {
            return {url: url};
        }));

        this.server.sendToVoiceClient("VoiceAssistantAnnounceFinished", {success: success});

        if (this.announcement === announcement && this.phase === PHASE.ANNOUNCING) {
            this.setPhase(PHASE.IDLE);

            if (startConversation && success) {
                this.scheduleFollowUp("");
            } else if (this.hasPendingTimer) {
                this.ring();
            }
        }
    }

    /**
     * @private
     * @returns {Promise<void>}
     */
    async ring() {
        const end = Date.now() + TIMER_RING_DURATION;

        this.stopMedia();
        this.hasPendingTimer = false;
        this.isRinging = true;
        this.setPhase(PHASE.RINGING);

        while (this.isRinging && this.phase === PHASE.RINGING && Date.now() < end) {
            await this.player.play([{samples: Tones.TIMER()}]);
            // The pause is what makes it possible to hear someone
            await AudioPlayer.SLEEP(TIMER_RING_PAUSE);
        }

        this.isRinging = false;
        if (this.phase === PHASE.RINGING) {
            this.setPhase(PHASE.IDLE);
        }
    }

    /**
     * @private
     * @param {Array<string>} ids
     */
    setActiveWakeWords(ids) {
        const available = this.wakeWordStore.getAvailable();

        this.changeSettings({
            activeWakeWords: [...new Set(ids)].filter(id => {
                return available.some(wakeWord => {
                    return wakeWord.id === id;
                });
            }).slice(0, MAX_ACTIVE_WAKE_WORDS)
        });
        this.log("info", `Active wake words: ${this.settings.activeWakeWords.join(", ") || "none"}`);

        this.loadWakeWords();
    }

    /**
     * @private
     */
    sendConfiguration() {
        const available = this.wakeWordStore.getAvailable();

        this.server.sendToVoiceClient("VoiceAssistantConfigurationResponse", {
            available_wake_words: available.map(wakeWord => {
                return {
                    id: wakeWord.id,
                    wake_word: wakeWord.wakeWord,
                    trained_languages: wakeWord.trainedLanguages
                };
            }),
            active_wake_words: this.settings.activeWakeWords.filter(id => {
                return available.some(wakeWord => {
                    return wakeWord.id === id;
                });
            }),
            max_active_wake_words: MAX_ACTIVE_WAKE_WORDS
        });
    }

    /**
     * @private
     * @param {any} command
     */
    handleMediaPlayerCommand(command) {
        if (command.key !== MEDIA_PLAYER_KEY) {
            return;
        }

        if (command.has_volume) {
            this.changeVolume(command.volume ?? 0);
        }

        if (command.has_media_url && command.media_url) {
            if (command.has_announcement && command.announcement) {
                this.announce([command.media_url], false);
            } else {
                this.playMedia(command.media_url);
            }
        }

        if (command.has_command) {
            switch (command.command) {
                case MEDIA_COMMAND.PAUSE:
                case MEDIA_COMMAND.STOP:
                    this.stopPlayback();
                    break;
                case MEDIA_COMMAND.MUTE:
                    this.changeSettings({speakerMuted: true});
                    break;
                case MEDIA_COMMAND.UNMUTE:
                    this.changeSettings({speakerMuted: false});
                    break;
                case MEDIA_COMMAND.VOLUME_UP:
                    this.changeVolume(this.settings.volume + VOLUME_STEP);
                    break;
                case MEDIA_COMMAND.VOLUME_DOWN:
                    this.changeVolume(this.settings.volume - VOLUME_STEP);
                    break;
            }
        }
    }

    /**
     * @private
     * @param {number} volume
     */
    changeVolume(volume) {
        this.changeSettings({
            volume: Math.round(Math.max(0, Math.min(1, volume)) * 100) / 100
        });
    }

    /**
     * @private
     * @param {string} url
     * @returns {Promise<void>}
     */
    async playMedia(url) {
        if (this.phase !== PHASE.IDLE) {
            return;
        }

        const playback = this.player.play([{url: url}]);
        const controller = this.player.current;

        this.isMediaPlaying = true;
        this.resetDetectors();
        this.server.broadcastState("MediaPlayerStateResponse", this.getMediaPlayerState());

        await playback;

        // Otherwise, something else is already playing
        if (this.player.current === undefined || this.player.current === controller) {
            this.stopMedia();
        }
    }

    /**
     * @private
     */
    getMediaPlayerState() {
        // There is also a state for announcements, but Home Assistant doesn't know it
        const isPlaying = this.isMediaPlaying || [PHASE.REPLYING, PHASE.ANNOUNCING, PHASE.RINGING].includes(this.phase);

        return {
            key: MEDIA_PLAYER_KEY,
            state: isPlaying ? MEDIA_STATE.PLAYING : MEDIA_STATE.IDLE,
            volume: this.settings.volume,
            muted: this.settings.speakerMuted
        };
    }

    /**
     * @private
     */
    getMuteSwitchState() {
        return {
            key: MUTE_SWITCH_KEY,
            state: this.settings.microphoneMuted
        };
    }

    /**
     * @public
     * @returns {Array<[string, object]>}
     */
    static GET_ENTITIES() {
        return [
            ["ListEntitiesMediaPlayerResponse", {
                object_id: "media_player",
                key: MEDIA_PLAYER_KEY,
                name: "Media player",
                // Home Assistant converts everything to the first one that fits
                supported_formats: [0, 1].map(purpose => {
                    return {
                        format: "wav",
                        sample_rate: AudioPlayer.SAMPLE_RATE,
                        num_channels: 1,
                        purpose: purpose,
                        sample_bytes: 2
                    };
                }),
                feature_flags: MEDIA_PLAYER_FEATURES
            }],
            ["ListEntitiesSwitchResponse", {
                object_id: "mute_microphone",
                key: MUTE_SWITCH_KEY,
                name: "Mute microphone",
                icon: "mdi:microphone-off",
                entity_category: 1
            }]
        ];
    }
}

/** VOICE_ASSISTANT, API_AUDIO, TIMERS, ANNOUNCE, START_CONVERSATION */
VoiceAssistant.FEATURE_FLAGS = 1 | 4 | 8 | 16 | 32;
VoiceAssistant.PHASE = PHASE;

module.exports = VoiceAssistant;
