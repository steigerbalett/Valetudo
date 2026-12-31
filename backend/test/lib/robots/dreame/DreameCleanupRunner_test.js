const assert = require("node:assert");
const { describe, it } = require("node:test");

const Logger = require("../../../../lib/Logger");
const {BatteryStateAttribute} = require("../../../../lib/entities/state/attributes");
const {FakeDreameRobot, segments, TIMING, waitFor} = require("./util/FakeDreameRobot");
const {sleep} = require("../../../../lib/utils/misc");

Logger.setLogLevel("error");

/**
 * Pretends that there is a setting that needs to be different for each segment
 */
class FakeParticipant {
    constructor(robot, name, values, options) {
        this.robot = robot;
        this.name = name;
        this.values = values;
        this.options = options ?? {};
        this.current = "-";
        robot.cleanupRunner.register(this);
    }

    async getPlan({segments: s, options}) {
        return s.some(e => this.values[e.id]) && !options.ignore ? {getValue: (e) => this.values[e.id] ?? null} : null;
    }

    needsPreparation(value) {
        return this.options.preparedValue !== undefined && value === this.options.preparedValue;
    }

    async prepare() {
        this.robot.log.push(`prepare ${this.name}`);
        await sleep(20);
    }

    async apply(value) {
        if (this.options.broken) {
            throw new Error("nope");
        }
        this.current = value ?? "-";
    }

    getStartOptions(value) {
        return value === this.options.twice ? {iterations: 2} : {};
    }

    async reset() {
        this.current = "-";
    }

    async onDone() {
        this.robot.log.push(`done ${this.name}`);
    }
}

const getRobot = (values, participantOptions, robotOptions) => {
    const robot = new FakeDreameRobot(robotOptions);
    robot.participant = new FakeParticipant(robot, "x", values, participantOptions);
    robot.describe = () => robot.cleanupRunner.participants.map(p => p.current).join("");

    return robot;
};
const isOver = (robot) => () => robot.log.at(-1).startsWith("done");

describe("DreameCleanupRunner", () => {
    it("starts everything as usual if there is nothing to do", async () => {
        const without = new FakeDreameRobot();
        await without.segmentation.executeSegmentAction(segments("2", "1"), {iterations: 3});
        assert.strictEqual(without.iterations, 3);
        await without.finish();
        await without.basic.start();
        assert.deepStrictEqual(without.log, ["clean 2,1", "full"]);
        assert.strictEqual(without.cleanupRunner.isActive, false);

        const irrelevant = getRobot({"1": "a"});
        await irrelevant.segmentation.executeSegmentAction(segments("2", "3"));
        assert.deepStrictEqual(irrelevant.log, ["clean 2,3 -"]);
        assert.strictEqual(irrelevant.cleanupRunner.isActive, false);
    });

    it("splits cleanups and only continues once the dock is done", async () => {
        const robot = getRobot({"1": "a", "2": "b", "3": "a"});

        await robot.segmentation.executeSegmentAction(segments("4", "1", "2", "3"), {iterations: 1});
        assert.deepStrictEqual(robot.log, ["clean 4 -"]);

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

        await robot.finish();
        await waitFor(() => robot.log.length === 2);
        assert.deepStrictEqual(robot.cleanupRunner.getStatus(robot.participant), {
            state: "cleaning", pending: [{value: "b", segments: segments("2")}]
        });
        await robot.finish();
        await waitFor(() => robot.log.length === 3);
        await robot.finish();
        await waitFor(isOver(robot));

        assert.deepStrictEqual(robot.log, ["clean 4 -", "clean 1,3 a", "clean 2 b", "done x"]);
        assert.strictEqual(robot.participant.current, "-");
    });

    it("combines multiple participants", async () => {
        const robot = getRobot({"1": "a", "2": "a", "3": "a"});
        const second = new FakeParticipant(robot, "y", {"1": "x", "2": "y", "3": "x", "5": "x"}, {twice: "y"});

        await robot.basic.start();
        for (let i = 2; i <= 5; i++) {
            await robot.finish();
            await waitFor(() => robot.log.length >= i);
        }

        assert.deepStrictEqual(robot.log.slice(0, 4), ["clean 1,3 ax", "clean 2 ay", "clean 4 --", "clean 5 -x"]);
        assert.strictEqual(robot.iterations, 1);
        await waitFor(isOver(robot));
        assert.deepStrictEqual(robot.log.slice(4), ["done x", "done y"]);
        assert.strictEqual(second.current, "-");
    });

    it("uses a regular full cleanup if everything can be cleaned in one go", async () => {
        const values = {"1": "a", "2": "a", "3": "a", "4": "a", "5": "a"};
        const robot = getRobot(values);
        await robot.basic.start();
        assert.deepStrictEqual(robot.log, ["full a"]);
        await robot.finish();
        await waitFor(isOver(robot));

        const withOptions = getRobot(values, {twice: "a"});
        await withOptions.basic.start();
        assert.deepStrictEqual(withOptions.log, ["clean 1,2,3,4,5 a"]);
        assert.strictEqual(withOptions.iterations, 2);
        withOptions.cleanupRunner.abandon();
    });

    it("resumes instead of starting over", async () => {
        const robot = getRobot({"1": "a"});
        await robot.segmentation.executeSegmentAction(segments("1", "2"));
        robot.setStatus("paused");
        await robot.basic.start();
        await robot.finish();
        await waitFor(() => robot.log.length === 3);

        assert.deepStrictEqual(robot.log, ["clean 1 a", "full a", "clean 2 -"]);
        robot.cleanupRunner.abandon();
    });

    ["stop", "home"].forEach(command => {
        it(`does not start further runs after ${command}`, async () => {
            const robot = getRobot({"1": "a"});
            await robot.segmentation.executeSegmentAction(segments("1", "2"));
            await robot.basic[command]();
            await robot.finish();
            await waitFor(isOver(robot));
            assert.strictEqual(robot.log.filter(l => l.startsWith("clean")).length, 1);
            assert.strictEqual(robot.participant.current, "-");
        });

        it(`does not start cleaning after ${command} while still preparing`, async () => {
            const robot = getRobot({"1": "a"}, {preparedValue: "a"});
            await robot.segmentation.executeSegmentAction(segments("1"));
            assert.strictEqual(robot.cleanupRunner.getStatus(robot.participant).state, "preparing");
            await robot.basic[command]();
            await sleep(60);
            assert.strictEqual(robot.log.filter(l => l.startsWith("clean")).length, 0);
            assert.strictEqual(robot.cleanupRunner.isActive, false);
        });
    });

    it("notices if the robot was stopped in the middle of a room", async () => {
        const robot = getRobot({"1": "a"});
        await robot.segmentation.executeSegmentAction(segments("1"));
        await robot.basic.stop();
        robot.ephemeralState.taskStatus = 0;
        robot.setStatus("idle");
        await waitFor(isOver(robot));
        assert.strictEqual(robot.participant.current, "-");
    });

    it("waits for the battery", async () => {
        const robot = getRobot({"1": "a"});
        await robot.segmentation.executeSegmentAction(segments("1", "2"));
        robot.state.upsertFirstMatchingAttribute(new BatteryStateAttribute({level: 10}));
        await robot.finish();
        await sleep(80);
        assert.strictEqual(robot.log.length, 1);

        robot.state.upsertFirstMatchingAttribute(new BatteryStateAttribute({level: 80}));
        await waitFor(() => robot.log.length === 2);
        robot.cleanupRunner.abandon();
    });

    it("reports if the robot never starts", async () => {
        const robot = getRobot({"1": "a"}, {}, {timing: {startTimeout: 30}});
        robot.brokenStart = true;
        await robot.segmentation.executeSegmentAction(segments("1", "2"));
        await waitFor(() => robot.events.length === 1);

        assert.match(robot.events[0].message, /did not start/);
        assert.strictEqual(robot.log.length, 1);
        await sleep(TIMING.tick);
        assert.strictEqual(robot.participant.current, "-");
    });

    it("does not start if something could not be applied", async () => {
        const robot = getRobot({"1": "a"}, {broken: true});

        await assert.rejects(robot.segmentation.executeSegmentAction(segments("1")), /nope/);
        assert.deepStrictEqual(robot.log, []);
        assert.strictEqual(robot.cleanupRunner.isActive, false);
    });
});
