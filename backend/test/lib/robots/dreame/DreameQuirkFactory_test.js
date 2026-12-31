const assert = require("node:assert");
const { describe, it } = require("node:test");

const DreameMiotHelper = require("../../../../lib/robots/dreame/DreameMiotHelper");
const DreameQuirkFactory = require("../../../../lib/robots/dreame/DreameQuirkFactory");

const QUIRKS = DreameQuirkFactory.KNOWN_QUIRKS;

class FakeRobot {
    constructor(props) {
        this.props = props ?? {};
        this.writes = [];
        this.deviceId = 1;
        this.ephemeralState = {taskStatus: 0, mopDockState: 0};
        this.miotHelper = new DreameMiotHelper({robot: this});
        this.quirks = new DreameQuirkFactory({robot: this});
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
                    if (this.props[`${p.siid}.${p.piid}`] !== undefined && p.piid !== 50) {
                        this.props[`${p.siid}.${p.piid}`] = p.value;
                    }
                });

                return args.map(() => ({code: 0}));
        }
    }
}

describe("DreameQuirkFactory", () => {
    it("reads and writes simple settings", async () => {
        for (const [quirkId, key, value, firmwareValue] of [
            [QUIRKS.MOP_TEMPERATURE, "28.46", "warm", 1],
            [QUIRKS.LOW_AREA_CLEANING_FREQUENCY, "28.51", "daily", 1],
            [QUIRKS.DND_NO_RESUME, "28.14", "on", 1],
            [QUIRKS.DND_NO_AUTO_EMPTY, "28.15", "on", 1],
            [QUIRKS.DND_REDUCED_VOLUME, "28.16", "on", 1],
            [QUIRKS.SMART_MOP_WASHING, "28.22", "on", 1],
            [QUIRKS.HAIR_COMPRESSION, "28.28", "on", 1]
        ]) {
            const robot = new FakeRobot({[key]: 0});
            const quirk = robot.quirks.getQuirk(quirkId);

            await quirk.setter(value);
            assert.strictEqual(robot.props[key], firmwareValue);
            assert.strictEqual(await quirk.getter(), value);
            await assert.rejects(async () => quirk.setter("toString"));
            await assert.rejects(async () => new FakeRobot().quirks.getQuirk(quirkId).getter());
        }
    });

    it("leaves other AI settings alone", async () => {
        const robot = new FakeRobot({"4.22": 0b1010000010010, "4.50": "[{\"k\":\"StainIdentify\",\"v\":1},{\"k\":\"PetPartClean\",\"v\":0}]"});

        await robot.quirks.getQuirk(QUIRKS.LARGE_PARTICLE_BOOST).setter("on");
        assert.strictEqual(robot.props["4.22"], 0b1110000010010);

        await robot.quirks.getQuirk(QUIRKS.STAIN_HANDLING).setter("avoid");
        assert.strictEqual(robot.props["4.22"], 0b1110000011010);
        assert.deepStrictEqual(robot.writes.at(-1), ["4.50", "{\"k\":\"StainIdentify\",\"v\":2}"]);
        assert.strictEqual(await robot.quirks.getQuirk(QUIRKS.STAIN_HANDLING).getter(), "detect");

        await robot.quirks.getQuirk(QUIRKS.PET_AREA_CLEANING).setter("on");
        assert.strictEqual(robot.props["4.22"], 0b1110000011010 | 0b10000000000);
        assert.deepStrictEqual(robot.writes.at(-1), ["4.50", "{\"k\":\"PetPartClean\",\"v\":1}"]);

        await robot.quirks.getQuirk(QUIRKS.STAIN_HANDLING).setter("off");
        assert.strictEqual(await robot.quirks.getQuirk(QUIRKS.STAIN_HANDLING).getter(), "off");
        await assert.rejects(robot.quirks.getQuirk(QUIRKS.UV_LIGHT).getter());
    });
});
