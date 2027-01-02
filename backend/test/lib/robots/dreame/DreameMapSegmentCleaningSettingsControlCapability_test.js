const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { describe, it } = require("node:test");

const DreameMapParser = require("../../../../lib/robots/dreame/DreameMapParser");
const DreameMapSegmentCleaningSettingsControlCapability = require("../../../../lib/robots/dreame/capabilities/DreameMapSegmentCleaningSettingsControlCapability");
const DreameMiotHelper = require("../../../../lib/robots/dreame/DreameMiotHelper");
const Logger = require("../../../../lib/Logger");
const stateAttrs = require("../../../../lib/entities/state/attributes");
const {FakeDreameRobot, segments, TIMING, waitFor} = require("./util/FakeDreameRobot");
const {sleep} = require("../../../../lib/utils/misc");

Logger.setLogLevel("error");

const FAN_SPEEDS = {low: 0, medium: 1, high: 2, max: 3};
const WATER_GRADES = {min: 1, low: 8, medium: 16, high: 24, max: 32};

class FakeSettingsRobot {
    constructor(props, settings) {
        this.props = props ?? {};
        this.edits = [];
        this.writes = [];
        this.deviceId = 1;
        this.ephemeralState = {taskStatus: 0, mopDockState: 0};
        this.miotHelper = new DreameMiotHelper({robot: this});
        this.pendingSettings = undefined;
        this.cleanupRunner = {register: () => {}};
        this.settings = {robot: {}};
        this.config = {
            get: (k) => this.settings[k],
            set: (k, v) => {
                this.settings[k] = v;
            }
        };
        this.state = {map: {
            metaData: {dreameSegmentCleaningSettings: settings},
            getSegments: () => [{id: "1", name: "Kitchen"}, {id: "2"}]
        }};
        this.capability = new DreameMapSegmentCleaningSettingsControlCapability({
            robot: this,
            fanSpeeds: FAN_SPEEDS,
            waterGrades: WATER_GRADES,
            confirmationDelay: 1
        });
    }

    async sendCommand(method, args) {
        switch (method) {
            case "get_properties":
                return args.map(p => {
                    const value = this.props[`${p.siid}.${p.piid}`];

                    return value === undefined ? {...p, code: -4001} : {...p, code: 0, value: value};
                });
            case "set_properties":
                args.forEach(p => {
                    this.writes.push([`${p.siid}.${p.piid}`, p.value]);
                    if (this.props[`${p.siid}.${p.piid}`] !== undefined) {
                        this.props[`${p.siid}.${p.piid}`] = p.value;
                    }
                });

                return args.map(() => ({code: 0}));
            case "action": {
                const {customeClean} = JSON.parse(args.in[0].value);
                this.edits.push(customeClean);
                this.pendingSettings = Object.fromEntries(customeClean.map(([id, fan, water, iterations, ...rest]) => {
                    return [id, [fan, water, iterations, 0, ...rest]];
                }));

                return {code: 0, out: [{piid: 6, value: 0}]};
            }
        }
    }

    pollMap() {
        if (!this.ignoresEdits && this.pendingSettings) {
            this.state.map.metaData.dreameSegmentCleaningSettings = this.pendingSettings;
        }
    }
}

describe("DreameMapSegmentCleaningSettingsControlCapability", () => {
    it("reads the settings of all segments", async () => {
        const robot = new FakeSettingsRobot({"4.26": 1}, {"1": [3, 24, 2, 1, 0, 1, 0]});

        assert.deepStrictEqual(await robot.capability.getConfiguration(), {
            enabled: true,
            suspended: false,
            segments: [
                {id: "1", name: "Kitchen", mode: "vacuum", fanSpeed: "max", waterGrade: "high", iterations: 2},
                {id: "2", name: undefined, mode: "vacuum_and_mop", fanSpeed: "medium", waterGrade: "medium", iterations: 1}
            ]
        });
    });

    it("writes all segments, but only changes what was changed", async () => {
        const robot = new FakeSettingsRobot({"4.26": 0}, {"1": [3, 23, 2, 1, 2, 545, 1], "2": [1, 16, 1, 2, 2, 33, 0]});
        const configuration = await robot.capability.getConfiguration();

        configuration.enabled = true;
        configuration.segments[0].mode = "mop";
        configuration.segments[1].waterGrade = "max";
        await robot.capability.setConfiguration(configuration);

        assert.deepStrictEqual(robot.edits, [[[1, 3, 23, 2, 1, 545, 1], [2, 1, 32, 1, 2, 1, 0]]]);
        assert.strictEqual(robot.props["4.26"], 1);
    });

    it("does not write anything without changes", async () => {
        const robot = new FakeSettingsRobot({"4.26": 1}, {});

        await robot.capability.setConfiguration(await robot.capability.getConfiguration());

        assert.deepStrictEqual(robot.edits, []);
        assert.deepStrictEqual(robot.writes, []);
    });

    it("reports if the firmware did not take over the settings", async () => {
        const robot = new FakeSettingsRobot({"4.26": 0}, {});
        const configuration = await robot.capability.getConfiguration();
        robot.ignoresEdits = true;
        configuration.enabled = true;
        configuration.segments[0].iterations = 3;

        await assert.rejects(robot.capability.setConfiguration(configuration), /did not confirm/);
        assert.strictEqual(robot.props["4.26"], 0);
    });

    it("refuses invalid settings, unknown formats and changes during a cleanup", async () => {
        const robot = new FakeSettingsRobot({"4.26": 0}, {});
        const configuration = await robot.capability.getConfiguration();

        for (const change of [{id: "7"}, {iterations: 4}, {mode: "dance"}, {fanSpeed: "constructor"}]) {
            await assert.rejects(robot.capability.setConfiguration({
                enabled: true, segments: [{...configuration.segments[0], ...change}]
            }), /Invalid settings/);
        }

        robot.ephemeralState.taskStatus = 1;
        await assert.rejects(robot.capability.setConfiguration(configuration), /during a cleanup/);

        await assert.rejects(new FakeSettingsRobot({"4.26": 0}, {"1": [1, 2]}).capability.getConfiguration(), /Unknown format/);
        await assert.rejects(new FakeSettingsRobot({"4.26": 0}).capability.getConfiguration(), /not sent its saved map/);
        await assert.rejects(new FakeSettingsRobot({}, {}).capability.getConfiguration());
    });

    it("uses the defaults of the firmware if there is nothing stored for the saved map", async () => {
        const parse = async (name) => {
            const data = await fs.promises.readFile(path.join(__dirname, "res/map", name));

            return DreameMapParser.PARSE(await DreameMapParser.PREPROCESS(data));
        };

        const map = await parse("l10su_3031_giant.bin");
        assert.deepStrictEqual(map.metaData.dreameSegmentCleaningSettings, {});

        const robot = new FakeSettingsRobot({"4.26": 1}, map.metaData.dreameSegmentCleaningSettings);
        const configuration = await robot.capability.getConfiguration();
        assert.deepStrictEqual(configuration.segments[0], {
            id: "1", name: "Kitchen", mode: "vacuum_and_mop", fanSpeed: "medium", waterGrade: "medium", iterations: 1
        });

        // Older firmwares neither have a rotation nor these settings
        assert.strictEqual((await parse("1c_1096_fullcleanup.bin")).metaData.dreameSegmentCleaningSettings, undefined);
    });

    it("finds the settings in the map without exposing them", async () => {
        const data = await fs.promises.readFile(path.join(__dirname, "res/map/x10plus_1104_with_obstacle.bin"));
        const map = await DreameMapParser.PARSE(await DreameMapParser.PREPROCESS(data));

        assert.deepStrictEqual(map.metaData.dreameSegmentCleaningSettings["1"], [1, 3, 1, 0, 2]);
        assert.ok(!JSON.stringify(map).includes("dreameSegmentCleaningSettings"));
        assert.deepStrictEqual(DreameMapParser.PARSE_SEGMENT_CLEANING_SETTINGS("{\"2\":[1]}"), {"2": [1]});
        assert.strictEqual(DreameMapParser.PARSE_SEGMENT_CLEANING_SETTINGS("nope"), undefined);
    });

    describe("vacuum then mop per segment", () => {
        const PRESETS = {
            operation_mode: ["OperationModeControlCapability", ["vacuum", "mop", "vacuum_and_mop", "vacuum_then_mop"]],
            fan_speed: ["FanSpeedControlCapability", ["low", "medium", "high"]],
            water_grade: ["WaterUsageControlCapability", ["low", "medium", "high"]]
        };

        // Firmware settings: 1 and 2 with a medium fan speed and water grade, 3 only vacuumed. All with a single pass
        const getRobot = async (vacuumThenMopSegmentIds) => {
            const robot = new FakeDreameRobot({mode: "vacuum_and_mop", props: {"4.26": 1}});
            robot.selected = {operation_mode: "vacuum_and_mop", fan_speed: "high", water_grade: "low"};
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
            robot.state.map.metaData = {vendorMapId: 1, dreameSegmentCleaningSettings: {"3": [1, 16, 1, 0, 0, 1, 0]}};
            robot.settingsControl = new DreameMapSegmentCleaningSettingsControlCapability({
                robot: robot,
                fanSpeeds: {low: 0, medium: 1, high: 2},
                waterGrades: {low: 8, medium: 16, high: 24},
                confirmationDelay: 1
            });
            robot.register(robot.settingsControl);

            robot.describe = () => {
                const {operation_mode: mode, fan_speed: fan, water_grade: water} = robot.selected;

                return robot.props["4.26"] === 1 ? "own" : `${mode} ${fan} ${water}`;
            };
            await robot.pollState();

            const configuration = await robot.settingsControl.getConfiguration();
            configuration.segments.filter(s => vacuumThenMopSegmentIds.includes(s.id)).forEach(s => {
                s.mode = "vacuum_then_mop";
            });
            await robot.settingsControl.setConfiguration(configuration);

            return robot;
        };
        const assertRestored = (robot) => {
            assert.strictEqual(robot.props["4.26"], 1);
            assert.deepStrictEqual(robot.selected, {operation_mode: "vacuum_and_mop", fan_speed: "high", water_grade: "low"});
            assert.strictEqual(robot.settingsControl.stored.override, undefined);
        };

        it("remembers the mode without the firmware knowing about it", async () => {
            const robot = await getRobot(["1"]);
            const modes = async () => (await robot.settingsControl.getConfiguration()).segments.map(s => s.mode).slice(0, 3);

            assert.deepStrictEqual(await modes(), ["vacuum_then_mop", "vacuum_and_mop", "vacuum"]);
            assert.strictEqual(robot.settings.robot.implementationSpecificConfig.foo, "bar");

            robot.state.map.metaData.vendorMapId = 2;
            assert.deepStrictEqual(await modes(), ["vacuum_and_mop", "vacuum_and_mop", "vacuum"]);
        });

        it("cleans a single segment and restores the settings afterwards", async () => {
            const robot = await getRobot(["1"]);

            await robot.segmentation.executeSegmentAction(segments("1"));
            assert.deepStrictEqual(robot.log, ["clean 1 vacuum_then_mop medium medium"]);
            assert.strictEqual((await robot.settingsControl.getConfiguration()).enabled, true);

            await robot.finish();
            await waitFor(() => robot.settingsControl.stored.override === undefined);
            assertRestored(robot);
        });

        it("cleans other segments with their own settings in a separate run", async () => {
            const robot = await getRobot(["1"]);

            await robot.segmentation.executeSegmentAction(segments("1", "2", "3"));
            await robot.finish();
            await waitFor(() => robot.log.length === 2);
            assert.deepStrictEqual(robot.log.slice(1), ["clean 2,3 own"]);
            assertRestored(robot);
            await robot.finish();
        });

        it("also applies to full cleanups", async () => {
            const robot = await getRobot(["1", "2"]);

            await robot.basic.start();
            assert.strictEqual(robot.log[0], "clean 1,2 vacuum_then_mop medium medium");
            await robot.finish();
            await waitFor(() => robot.log.length === 2);
            assert.deepStrictEqual(robot.log.slice(1), ["clean 3,4,5 own"]);
            await robot.finish();

            const untouched = await getRobot([]);
            await untouched.basic.start();
            assert.deepStrictEqual(untouched.log, ["full own"]);
            await untouched.finish();
        });

        it("restores the settings if stopped, refused or interrupted by a restart", async () => {
            const stopped = await getRobot(["1"]);
            await stopped.segmentation.executeSegmentAction(segments("1", "2"));
            await stopped.basic.stop();
            await stopped.finish();
            await waitFor(() => stopped.settingsControl.stored.override === undefined);
            assertRestored(stopped);
            assert.strictEqual(stopped.log.filter(l => l.startsWith("clean")).length, 1);

            const refused = await getRobot(["1"]);
            refused.capabilities.OperationModeControlCapability.selectPreset = async (preset) => {
                refused.selected.operation_mode = preset === "vacuum_then_mop" ? "vacuum_and_mop" : preset;
            };
            await assert.rejects(refused.segmentation.executeSegmentAction(segments("1")), /did not confirm/);
            assert.deepStrictEqual(refused.log, []);
            assertRestored(refused);

            const restarted = await getRobot(["1"]);
            await restarted.settingsControl.overrideWithVacuumThenMop({fanSpeed: "low", waterGrade: "low"});
            assert.strictEqual(restarted.props["4.26"], 0);
            await restarted.basic.start();
            await restarted.finish();
            restarted.cleanupRunner.handleAbort();
            await waitFor(() => restarted.settingsControl.stored.override === undefined);
            assertRestored(restarted);
        });

        describe("ignoring the settings of the segments once", () => {
            const IGNORE = {ignoreSegmentSettings: true};
            const getMopRobot = async (ids) => {
                const robot = await getRobot(ids);
                robot.selected.operation_mode = "mop"; // The state doesn't know about this yet
                return robot;
            };
            const assertUsedAgain = async (robot) => {
                await waitFor(() => robot.settingsControl.stored.override === undefined);
                assert.strictEqual(robot.props["4.26"], 1);
                assert.deepStrictEqual(robot.selected, {operation_mode: "mop", fan_speed: "high", water_grade: "low"});
            };

            it("applies to a single segment cleanup", async () => {
                const robot = await getMopRobot(["1"]);

                await robot.segmentation.executeSegmentAction(segments("1", "2"), IGNORE);
                assert.deepStrictEqual(robot.log, ["clean 1,2 mop high low"]);
                const during = await robot.settingsControl.getConfiguration();
                assert.strictEqual(during.enabled, true);
                assert.strictEqual(during.suspended, true);

                await robot.finish();
                await assertUsedAgain(robot);
                assert.strictEqual((await robot.settingsControl.getConfiguration()).suspended, false);

                await robot.segmentation.executeSegmentAction(segments("2"));
                assert.deepStrictEqual(robot.log.slice(1), ["clean 2 own"]);
                await robot.finish();
            });

            it("applies to a full cleanup", async () => {
                const robot = await getMopRobot(["1"]);

                await robot.basic.start(IGNORE);
                assert.deepStrictEqual(robot.log, ["full mop high low"]);
                await robot.finish();
                await assertUsedAgain(robot);
            });

            it("ends if stopped in the room or if the robot does not start", async () => {
                const stopped = await getMopRobot([]);
                await stopped.segmentation.executeSegmentAction(segments("1"), IGNORE);
                await stopped.basic.stop();
                stopped.ephemeralState.taskStatus = 0;
                stopped.setStatus("idle");
                await assertUsedAgain(stopped);

                const failed = await getMopRobot([]);
                failed.segmentation.startSegmentAction = async () => {
                    throw new Error("nope");
                };
                await assert.rejects(failed.segmentation.executeSegmentAction(segments("1"), IGNORE), /nope/);
                await assertUsedAgain(failed);
            });

            it("continues after a pause", async () => {
                const robot = await getMopRobot([]);
                await robot.segmentation.executeSegmentAction(segments("1"), IGNORE);
                robot.setStatus("paused");
                await sleep(TIMING.tick * 5);
                await robot.basic.start();
                assert.deepStrictEqual(robot.log.slice(1), ["full mop high low"]);
                await robot.finish();
                await assertUsedAgain(robot);
            });

            it("changes nothing if the segments don't have their own settings", async () => {
                const robot = await getMopRobot([]);
                robot.props["4.26"] = 0;
                await robot.segmentation.executeSegmentAction(segments("1"), IGNORE);
                assert.deepStrictEqual(robot.log, ["clean 1 mop high low"]);
                await robot.finish();
                await sleep(TIMING.tick * 5);
                assert.strictEqual(robot.props["4.26"], 0);
            });
        });
    });
});
