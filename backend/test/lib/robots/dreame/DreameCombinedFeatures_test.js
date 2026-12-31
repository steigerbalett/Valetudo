const assert = require("node:assert");
const { describe, it } = require("node:test");

const DreameFloorDetergentControlCapability = require("../../../../lib/robots/dreame/capabilities/DreameFloorDetergentControlCapability");
const DreameMapSegmentCleaningSettingsControlCapability = require("../../../../lib/robots/dreame/capabilities/DreameMapSegmentCleaningSettingsControlCapability");
const Logger = require("../../../../lib/Logger");
const stateAttrs = require("../../../../lib/entities/state/attributes");
const {FakeDreameRobot, segments, waitFor} = require("./util/FakeDreameRobot");

Logger.setLogLevel("error");

const PRESETS = {
    operation_mode: ["OperationModeControlCapability", ["vacuum", "mop", "vacuum_and_mop", "vacuum_then_mop"]],
    fan_speed: ["FanSpeedControlCapability", ["low", "medium", "high"]],
    water_grade: ["WaterUsageControlCapability", ["low", "medium", "high"]]
};

const getRobot = async (options) => {
    const robot = new FakeDreameRobot({
        mode: "vacuum_and_mop",
        props: {"4.26": 1, "28.44": 1, "28.45": 0, "28.52": 1, "4.37": 1, "4.22": 14, "27.46": 1}
    });
    robot.selected = {operation_mode: options.mode, fan_speed: "high", water_grade: "low"};
    robot.pollState = async () => {
        Object.entries(robot.selected).forEach(([type, value]) => {
            robot.state.upsertFirstMatchingAttribute(new stateAttrs.PresetSelectionStateAttribute({type: type, value: value}));
        });
    };
    Object.entries(PRESETS).forEach(([type, [capability, presets]]) => {
        robot.capabilities[capability] = {
            getPresets: () => presets,
            selectPreset: async (preset) => {
                robot.selected[type] = preset;
            }
        };
    });
    robot.state.map.metaData = {vendorMapId: 1, dreameSegmentCleaningSettings: {}};
    robot.describe = () => {
        const {operation_mode: mode, fan_speed: fan, water_grade: water} = robot.selected;

        return `[a${robot.props["28.44"]} b${robot.props["28.45"]}] ${robot.props["4.26"] === 1 ? "own" : `${mode} ${fan} ${water}`}`;
    };

    robot.settingsControl = robot.register(new DreameMapSegmentCleaningSettingsControlCapability({
        robot: robot,
        fanSpeeds: {low: 0, medium: 1, high: 2},
        waterGrades: {low: 8, medium: 16, high: 24},
        confirmationDelay: 1
    }));
    robot.detergent = robot.register(new DreameFloorDetergentControlCapability({robot: robot, drainTime: 20}));
    await robot.pollState();

    const configuration = await robot.settingsControl.getConfiguration();
    configuration.segments.filter(s => options.vacuumThenMop.includes(s.id)).forEach(s => {
        s.mode = "vacuum_then_mop";
    });
    await robot.settingsControl.setConfiguration(configuration);
    await robot.detergent.setConfiguration({
        enabled: true,
        splitFullCleanup: true,
        drainOnSwitch: false,
        tanks: {a: {label: "Wood"}, b: {label: "Stone"}},
        materials: {generic: "none", wood: "a", tile: "b"}
    });

    return robot;
};

const assertRuns = async (robot, runs) => {
    for (let i = 1; i <= runs.length; i++) {
        await waitFor(() => robot.log.length === i);
        assert.deepStrictEqual(robot.log, runs.slice(0, i));
        await robot.finish();
    }

    await waitFor(() => robot.settingsControl.stored.override === undefined);
    assert.strictEqual(robot.props["4.26"], 1);
};

describe("Combination of the detergent tanks and segment settings", () => {
    it("uses the right tank for segments that are vacuumed and then mopped", async () => {
        const robot = await getRobot({mode: "vacuum_and_mop", vacuumThenMop: ["1", "2"]});

        await robot.segmentation.executeSegmentAction(segments("1", "2"));
        await assertRuns(robot, [
            "clean 1 [a1 b0] vacuum_then_mop medium medium",
            "clean 2 [a0 b2] vacuum_then_mop medium medium"
        ]);
    });

    it("combines different tanks with different settings in the order of the segments", async () => {
        const robot = await getRobot({mode: "vacuum_and_mop", vacuumThenMop: ["1"]});

        await robot.segmentation.executeSegmentAction(segments("1", "2", "3"));
        await assertRuns(robot, [
            "clean 1 [a1 b0] vacuum_then_mop medium medium",
            "clean 2 [a0 b2] own",
            "clean 3 [a1 b0] own"
        ]);
    });

    it("ignores the segment settings for all tanks", async () => {
        const robot = await getRobot({mode: "mop", vacuumThenMop: ["1"]});

        await robot.segmentation.executeSegmentAction(segments("1", "2"), {ignoreSegmentSettings: true});
        await assertRuns(robot, [
            "clean 1 [a1 b0] mop high low",
            "clean 2 [a0 b2] mop high low"
        ]);
    });
});
