const CapabilityRouter = require("./CapabilityRouter");

class MapSegmentCleaningSettingsControlCapabilityRouter extends CapabilityRouter {
    initRoutes() {
        this.router.get("/", async (req, res) => {
            try {
                res.json(await this.capability.getConfiguration());
            } catch (e) {
                this.sendErrorResponse(req, res, e);
            }
        });

        this.router.put("/", this.validator, async (req, res) => {
            try {
                await this.capability.setConfiguration(req.body);

                res.sendStatus(200);
            } catch (e) {
                this.sendErrorResponse(req, res, e);
            }
        });
    }
}

module.exports = MapSegmentCleaningSettingsControlCapabilityRouter;
