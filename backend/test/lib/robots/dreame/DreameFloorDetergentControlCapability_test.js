const assert = require("node:assert");
const { describe, it } = require("node:test");

const DreameFloorDetergentControlCapability = require("../../../../lib/robots/dreame/capabilities/DreameFloorDetergentControlCapability");
const Logger = require("../../../../lib/Logger");
const {FakeDreameRobot, segments, waitFor} = require("./util/FakeDreameRobot");
const {sleep} = require("../../../../lib/utils/misc");

Logger.setLogLevel("error");

const CONFIG = {
    enabled: true,
    splitFullCleanup: true,
    drainOnSwitch: true,
    tanks: {a: {label: "Wood"}, b: {label: "Stone"}},
    materials: {generic: "none", wood: "a", tile: "b"}
};

class FakeRobot extends FakeDreameRobot {
    constructor(options) {
        super({
            ...options,
            props: {"28.44": 1, "28.45": 0, "28.52": 1, "4.37": 1, "4.22": 14, "27.46": 1, ...options?.props}
        });
        this.detergent = this.register(new DreameFloorDetergentControlCapability({robot: this, drainTime: 20}));
    }

    get tank() {
        return `a${this.props["28.44"]} b${this.props["28.45"]} m${this.props["28.52"]}`;
    }

    describe() {
        return `[${this.tank}]`;
    }
}

describe("DreameFloorDetergentControlCapability", () => {
    it("does not change anything while disabled", async () => {
        const robot = new FakeRobot();
        await robot.segmentation.executeSegmentAction(segments("1", "2"));
        await robot.finish();
        await robot.basic.start();

        assert.deepStrictEqual(robot.log, ["clean 1,2 [a1 b0 m1]", "full [a1 b0 m1]"]);
    });

    it("keeps other robot settings when storing the configuration", async () => {
        const robot = new FakeRobot();
        await robot.detergent.setConfiguration(CONFIG);

        assert.deepStrictEqual(await robot.detergent.getConfiguration(), CONFIG);
        assert.strictEqual(robot.settings.robot.implementationSpecificConfig.foo, "bar");
        assert.strictEqual(robot.settings.robot.implementation, "auto");
    });

    it("refuses to be enabled if the firmware has no tank switches", async () => {
        const robot = new FakeRobot({props: {"28.45": undefined}});

        await assert.rejects(robot.detergent.setConfiguration(CONFIG), /does not provide/);
        assert.strictEqual((await robot.detergent.getConfiguration()).enabled, false);
    });

    it("rejects invalid configurations", async () => {
        const robot = new FakeRobot();

        await assert.rejects(robot.detergent.setConfiguration({...CONFIG, materials: {...CONFIG.materials, wood: "c"}}));
        await assert.rejects(robot.detergent.setConfiguration({...CONFIG, tanks: {...CONFIG.tanks, b: {label: 9}}}));
    });

    it("uses tank B on every wash and enables what the firmware requires for that", async () => {
        const robot = new FakeRobot({props: {"4.22": 0b1100000110, "4.37": 0}});
        robot.settings.robot.implementationSpecificConfig.floorDetergents = {
            ...CONFIG, tanks: {a: {label: "Wood", dosingLevel: 3}, b: {label: "Stone", dosingLevel: 1}}
        };
        assert.deepStrictEqual(await robot.detergent.getConfiguration(), CONFIG);

        await robot.detergent.selectTank("a");
        assert.strictEqual(robot.tank, "a1 b0 m1");
        assert.strictEqual(robot.props["4.22"], 0b1100000110);
        assert.strictEqual(robot.props["4.37"], 1);

        robot.props["28.45"] = 1;
        await robot.detergent.selectTank("b");
        assert.strictEqual(robot.tank, "a0 b2 m1");
        assert.strictEqual(robot.props["4.22"], 0b1100010110);
    });

    it("still selects tank B if the AI settings can't be read", async () => {
        const robot = new FakeRobot({props: {"4.22": undefined}});

        await robot.detergent.selectTank("b");
        assert.strictEqual(robot.tank, "a0 b2 m1");
        assert.strictEqual(robot.props["4.22"], undefined);
    });

    it("cleans one group per tank and only switches once the dock is done", async () => {
        const robot = new FakeRobot();
        await robot.detergent.setConfiguration(CONFIG);
        assert.strictEqual(robot.tank, "a0 b0 m0");
        robot.detergent.activeTank = "a";

        await robot.segmentation.executeSegmentAction(segments("4", "1", "2", "3"));
        assert.deepStrictEqual(robot.log, ["clean 4,1,3 [a1 b0 m1]"]);

        // Mid-cleanup mop wash
        robot.setStatus("docked");
        robot.ephemeralState.mopDockState = 1;
        await sleep(60);
        assert.strictEqual(robot.log.length, 1);

        // Final mop wash
        await robot.finish();
        robot.ephemeralState.mopDockState = 1;
        await sleep(60);
        assert.strictEqual(robot.log.length, 1);
        assert.strictEqual(robot.tank, "a1 b0 m1");

        await robot.finish();
        await waitFor(() => robot.log.length === 3);
        assert.deepStrictEqual(robot.log.slice(1), ["drain", "clean 2 [a0 b2 m1]"]);

        await robot.finish();
        await waitFor(() => robot.tank === "a0 b0 m0");
        assert.strictEqual((await robot.detergent.getStatus()).state, "idle");
        assert.strictEqual(robot.log.length, 3);
    });

    it("splits full cleanups", async () => {
        const robot = new FakeRobot();
        await robot.detergent.setConfiguration({...CONFIG, drainOnSwitch: false});
        await robot.basic.start();
        await robot.finish();
        await waitFor(() => robot.log.length === 2);
        await robot.finish();
        await waitFor(() => robot.log.length === 3);

        assert.deepStrictEqual(robot.log, [
            "clean 1,3,4 [a1 b0 m1]",
            "clean 2 [a0 b2 m1]",
            "clean 5 [a0 b0 m0]"
        ]);
        robot.cleanupRunner.abandon();
    });

    it("uses a regular full cleanup if that is not to be split", async () => {
        const robot = new FakeRobot();
        await robot.detergent.setConfiguration({...CONFIG, splitFullCleanup: false, materials: {...CONFIG.materials, generic: "a"}});
        await robot.basic.start();

        assert.deepStrictEqual(robot.log, ["full [a1 b0 m1]"]);
    });

    it("resumes instead of starting over", async () => {
        const robot = new FakeRobot();
        await robot.detergent.setConfiguration({...CONFIG, drainOnSwitch: false});
        await robot.segmentation.executeSegmentAction(segments("1", "2"));
        robot.setStatus("paused");
        await robot.basic.start();
        await robot.finish();
        await waitFor(() => robot.log.length === 3);

        assert.deepStrictEqual(robot.log, ["clean 1 [a1 b0 m1]", "full [a1 b0 m1]", "clean 2 [a0 b2 m1]"]);
        robot.cleanupRunner.abandon();
    });

    ["stop", "home"].forEach(command => {
        it(`does not start further groups after ${command}`, async () => {
            const robot = new FakeRobot();
            await robot.detergent.setConfiguration(CONFIG);
            robot.detergent.activeTank = "a";
            await robot.segmentation.executeSegmentAction(segments("1", "2"));
            await robot.basic[command]();
            await robot.finish();
            await waitFor(() => robot.tank === "a0 b0 m0");

            assert.strictEqual(robot.log.filter(l => l.startsWith("clean")).length, 1);
        });

        it(`does not start cleaning after ${command} while draining`, async () => {
            const robot = new FakeRobot();
            await robot.detergent.setConfiguration(CONFIG);
            await robot.segmentation.executeSegmentAction(segments("2"));
            assert.strictEqual((await robot.detergent.getStatus()).state, "draining");
            await robot.basic[command]();
            await sleep(80);

            assert.strictEqual(robot.log.filter(l => l.startsWith("clean")).length, 0);
        });
    });

    it("ignores vacuum-only cleanups", async () => {
        const robot = new FakeRobot({mode: "vacuum"});
        await robot.detergent.setConfiguration(CONFIG);
        await robot.segmentation.executeSegmentAction(segments("1", "2"));

        assert.deepStrictEqual(robot.log, ["clean 1,2 [a0 b0 m0]"]);
    });

    it("reads all known diagnostic values without writing anything", async () => {
        const robot = new FakeRobot({props: {"27.4": 0, "27.61": "x".repeat(2000), "28.150": 7, "20.1": 55}});
        const before = {...robot.props};
        const [first, second] = await Promise.all([robot.detergent.getDiagnostics(), robot.detergent.getDiagnostics()]);

        assert.strictEqual(first, second);
        assert.deepStrictEqual(first, {
            "20.1": 55, "27.4": 0, "27.46": 1, "27.61": "x".repeat(1500), "28.44": 1, "28.45": 0, "28.52": 1, "28.150": 7, "4.22": 14, "4.37": 1
        });
        assert.deepStrictEqual(robot.props, before);
        assert.strictEqual(robot.log.length, 0);
        assert.strictEqual(robot.detergent.pendingDiagnostics, null);
    });

    describe("with modes per segment", () => {
        const getRobot = (modes, enabled, options) => {
            const robot = new FakeRobot(options);
            robot.cleanupRunner.register({
                getSegmentModes: async () => enabled === false ? null : modes,
                getPlan: async () => null
            });

            return robot;
        };

        it("ignores vacuumed segments and the mode of the robot", async () => {
            const robot = getRobot({"1": "mop", "2": "vacuum", "3": "vacuum_and_mop"}, true, {mode: "vacuum"});
            await robot.detergent.setConfiguration(CONFIG);

            await robot.segmentation.executeSegmentAction(segments("1", "2", "3"));
            await waitFor(() => robot.log.length === 2);
            assert.deepStrictEqual(robot.log, ["drain", "clean 1,2,3 [a1 b0 m1]"]);
            await robot.finish();
        });

        it("does nothing if everything is only vacuumed", async () => {
            const robot = getRobot({"1": "vacuum", "2": "vacuum"});
            await robot.detergent.setConfiguration(CONFIG);
            const tank = robot.tank;

            await robot.segmentation.executeSegmentAction(segments("1", "2"));
            assert.deepStrictEqual(robot.log.filter(l => l.startsWith("clean")), [`clean 1,2 [${tank}]`]);
            await robot.finish();
        });

        it("uses the mode of the robot if they are disabled", async () => {
            const robot = getRobot({"1": "mop", "2": "mop"}, false, {mode: "vacuum"});
            await robot.detergent.setConfiguration(CONFIG);
            const tank = robot.tank;

            await robot.segmentation.executeSegmentAction(segments("1", "2"));
            assert.deepStrictEqual(robot.log.filter(l => l.startsWith("clean")), [`clean 1,2 [${tank}]`]);
            await robot.finish();
        });
    });
});
