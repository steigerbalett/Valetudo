const DreameBasicControlCapability = require("../../../../../lib/robots/dreame/capabilities/DreameBasicControlCapability");
const DreameCleanupRunner = require("../../../../../lib/robots/dreame/DreameCleanupRunner");
const DreameMapSegmentationCapability = require("../../../../../lib/robots/dreame/capabilities/DreameMapSegmentationCapability");
const DreameMiotHelper = require("../../../../../lib/robots/dreame/DreameMiotHelper");
const entities = require("../../../../../lib/entities");
const ValetudoMapSegment = require("../../../../../lib/entities/core/ValetudoMapSegment");
const {sleep} = require("../../../../../lib/utils/misc");

const stateAttrs = entities.state.attributes;

const MATERIALS = {
    "1": "wood_vertical",
    "2": "tile",
    "3": "wood_horizontal",
    "4": "carpet_low",
    "5": "generic"
};
const TIMING = {tick: 5, settle: 20, startTimeout: 300, totalTimeout: 5000};

/**
 * Simulates just enough of the firmware to record what would happen on a real device
 */
class FakeDreameRobot {
    constructor(options) {
        this.log = [];
        this.events = [];
        this.props = {...options?.props};
        this.settings = {robot: {implementation: "auto", implementationSpecificConfig: {foo: "bar"}}};
        this.config = {
            get: (k) => this.settings[k],
            set: (k, v) => {
                this.settings[k] = v;
            }
        };
        this.ephemeralState = {taskStatus: 0, mopDockState: 0, autoEmptyDockState: 0};
        this.valetudoEventStore = {raise: e => this.events.push(e)};
        this.capabilities = {};
        this.deviceId = 1;
        this.state = new entities.state.RobotState({map: {
            getSegments: () => Object.keys(MATERIALS).map(id => new ValetudoMapSegment({id: id, material: MATERIALS[id]}))
        }});
        this.miotHelper = new DreameMiotHelper({robot: this});
        this.cleanupRunner = new DreameCleanupRunner({robot: this, timing: {...TIMING, ...options?.timing}});
        this.setStatus("docked");
        this.setMode(options?.mode ?? "mop");

        this.segmentation = this.register(new DreameMapSegmentationCapability({
            robot: this,
            miot_actions: {start: {siid: 4, aiid: 1}},
            miot_properties: {mode: {piid: 1}, additionalCleanupParameters: {piid: 10}},
            segmentCleaningModeId: 18,
            iterationsSupported: 4,
            customOrderSupported: true,
            newOrder: true
        }));
        this.basic = this.register(new DreameBasicControlCapability({robot: this, miot_actions: {
            start: {siid: 2, aiid: 1}, pause: {siid: 2, aiid: 2}, stop: {siid: 4, aiid: 2}, home: {siid: 3, aiid: 1}
        }}));
    }

    register(capability) {
        this.capabilities[capability.getType()] = capability;

        return capability;
    }

    async pollState() {
        /* intentional */
    }

    /**
     * What to log on each start
     */
    describe() {
        return "";
    }

    setStatus(value) {
        this.state.upsertFirstMatchingAttribute(new stateAttrs.StatusStateAttribute({value: value}));
    }

    setMode(value) {
        this.state.upsertFirstMatchingAttribute(new stateAttrs.PresetSelectionStateAttribute({
            type: stateAttrs.PresetSelectionStateAttribute.TYPE.OPERATION_MODE, value: value
        }));
    }

    async sendCommand(method, args) {
        switch (method) {
            case "get_properties":
                return args.map(p => {
                    const value = this.props[`${p.siid}.${p.piid}`];

                    return value === undefined ? {code: -4001} : {code: 0, value: value};
                });
            case "set_properties":
                args.forEach(p => {
                    this.props[`${p.siid}.${p.piid}`] = p.value;
                });

                return args.map(() => ({code: 0}));
            case "action":
                if (args.siid === 4 && args.aiid === 1) {
                    const selects = JSON.parse(args.in[1].value).selects;
                    this.iterations = selects[0][1];
                    this.begin(`clean ${selects.map(s => s[0]).join(",")}`);
                } else if (args.siid === 4 && args.aiid === 4) {
                    this.log.push("drain");
                } else if (args.siid === 2 && args.aiid === 1) {
                    this.begin("full");
                } else {
                    this.log.push(`action ${args.siid}.${args.aiid}`);
                }

                return {code: 0};
        }
    }

    begin(what) {
        this.log.push(`${what} ${this.describe()}`.trim());

        if (!this.brokenStart) {
            this.ephemeralState.taskStatus = 1;
            this.setStatus("cleaning");
        }
    }

    async finish() {
        await sleep(TIMING.tick * 3); // Give the runner the chance to notice that the robot was active
        this.ephemeralState.taskStatus = 0;
        this.ephemeralState.mopDockState = 0;
        this.setStatus("docked");
    }
}

module.exports = {
    FakeDreameRobot: FakeDreameRobot,
    TIMING: TIMING,
    segments: (...ids) => ids.map(id => new ValetudoMapSegment({id: id})),
    waitFor: async (fn) => {
        for (let i = 0; i < 200; i++) {
            if (fn()) {
                return;
            }
            await sleep(5);
        }
        throw new Error("waitFor timeout");
    }
};
