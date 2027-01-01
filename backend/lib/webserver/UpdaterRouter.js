const express = require("express");
const Logger = require("../Logger");
const UpdateChannel = require("../updater/lib/UpdateChannel");
const UpdateSource = require("../updater/lib/UpdateSource");

class UpdaterRouter {
    /**
     *
     * @param {object} options
     * @param {import("../updater/Updater")} options.updater
     * @param {import("../Configuration")} options.config
     * @param {*} options.validator
     */
    constructor(options) {
        this.router = express.Router({mergeParams: true});

        this.config = options.config;
        this.updater = options.updater;
        this.validator = options.validator;

        this.initRoutes();
    }


    initRoutes() {
        this.router.get("/state", (req, res) => {
            res.json(this.updater.state);
        });

        this.router.put("/", this.validator, async (req, res) => {
            try {
                switch (req.body.action) {
                    case "check":
                        this.updater.triggerCheck(req.body.force === true, req.body.version);
                        break;
                    case "download":
                        this.updater.triggerDownload();
                        break;
                    case "apply":
                        this.updater.triggerApply();
                        break;
                    default:
                        // noinspection ExceptionCaughtLocallyJS
                        throw new Error("Invalid action");
                }

                res.sendStatus(200);
            } catch (e) {
                Logger.warn("Error while executing action \"" + req.body.action + "\" for Updater", e);
                res.status(400).json(e.message);
            }
        });

        this.router.get("/releases", async (req, res) => {
            try {
                const releases = await this.updater.updateProvider.fetchSelectableReleases();

                res.json(releases.map(release => {
                    return {
                        version: release.version,
                        releaseTimestamp: release.releaseTimestamp
                    };
                }));
            } catch (e) {
                Logger.warn("Error while fetching the selectable releases", e);
                res.status(500).json(e.message);
            }
        });

        this.router.get("/config", (req, res) => {
            const currentConfig = this.config.get("updater");

            res.json({
                updateProvider: UpdateChannel.getUpdateProviderType(currentConfig.updateProvider),
                customAddress: UpdateChannel.getCustomAddress(currentConfig.updateProvider)
            });
        });

        this.router.put("/config", this.validator, (req, res) => {
            if (typeof req.body.updateProvider === "string") {
                const currentConfig = this.config.get("updater");
                const customAddress = (req.body.customAddress ?? UpdateChannel.getCustomAddress(currentConfig.updateProvider)).trim();

                if (customAddress !== "") {
                    try {
                        UpdateSource.parse(customAddress);
                    } catch (e) {
                        res.status(400).json(e.message);

                        return;
                    }
                }

                let newUpdateProviderConfig;

                switch (req.body.updateProvider) {
                    case "github":
                    case "github_fork":
                    case "github_nightly":
                    case "custom":
                        newUpdateProviderConfig = UpdateChannel.getConfigForUpdateProviderType(req.body.updateProvider, customAddress);
                        break;
                }

                if (newUpdateProviderConfig) {
                    this.config.set("updater", Object.assign({}, currentConfig, {updateProvider: newUpdateProviderConfig}));

                    res.sendStatus(200);
                } else {
                    res.sendStatus(400);
                }
            } else {
                res.sendStatus(400);
            }
        });
    }

    getRouter() {
        return this.router;
    }
}

module.exports = UpdaterRouter;
