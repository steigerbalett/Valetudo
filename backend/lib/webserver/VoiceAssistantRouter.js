const express = require("express");

class VoiceAssistantRouter {
    /**
     *
     * @param {object} options
     * @param {import("../voice/VoiceAssistantManager")} options.voiceAssistantManager
     * @param {*} options.validator
     */
    constructor(options) {
        this.router = express.Router({mergeParams: true});

        this.voiceAssistantManager = options.voiceAssistantManager;
        this.validator = options.validator;

        this.initRoutes();
    }


    initRoutes() {
        this.router.get("/status", async (req, res) => {
            const status = await this.voiceAssistantManager.getStatus();

            res.json({
                supported: this.voiceAssistantManager.isSupported(),
                running: status !== undefined,
                ...status
            });
        });

        this.router.get("/config", (req, res) => {
            res.json(this.voiceAssistantManager.getConfig());
        });

        this.router.put("/config", this.validator, (req, res) => {
            this.voiceAssistantManager.setConfig({
                enabled: req.body.enabled,
                microphoneGain: req.body.microphoneGain,
                wakeSound: req.body.wakeSound,
                listenWhileCleaning: req.body.listenWhileCleaning
            });

            res.sendStatus(200);
        });

        this.router.put("/actions", this.validator, (req, res) => {
            if (req.body.action === "test_speaker") {
                this.voiceAssistantManager.testSpeaker();

                res.sendStatus(200);
            } else if (req.body.action === "forget_encryption_key") {
                this.voiceAssistantManager.forgetEncryptionKey();

                res.sendStatus(200);
            } else {
                res.sendStatus(400);
            }
        });
    }

    getRouter() {
        return this.router;
    }
}

module.exports = VoiceAssistantRouter;
