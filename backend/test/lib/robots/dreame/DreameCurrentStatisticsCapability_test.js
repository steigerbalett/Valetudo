const assert = require("node:assert");
const { describe, it } = require("node:test");

const DreameCurrentStatisticsCapability = require("../../../../lib/robots/dreame/capabilities/DreameCurrentStatisticsCapability");
const DreameMiotHelper = require("../../../../lib/robots/dreame/DreameMiotHelper");

class FakeRobot {
    constructor(props) {
        this.props = props ?? {};
        this.writes = [];
        this.deviceId = 1;
        this.ephemeralState = {taskStatus: 0, mopDockState: 0};
        this.miotHelper = new DreameMiotHelper({robot: this});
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

describe("DreameCurrentStatisticsCapability", () => {
    const getStatistics = async (props, mopDockState) => {
        const robot = new FakeRobot({"4.2": 5, "4.3": 10, ...props});
        robot.ephemeralState.mopDockState = mopDockState;

        const statistics = await new DreameCurrentStatisticsCapability({
            robot: robot,
            miot_properties: {
                time: {siid: 4, piid: 2},
                area: {siid: 4, piid: 3},
                progress: {siid: 4, piid: 63},
                dryingProgress: {siid: 4, piid: 64},
                dryingTime: {siid: 4, piid: 40},
                quietDrying: {siid: 28, piid: 27}
            }
        }).getStatistics();

        return Object.fromEntries(statistics.map(s => [s.type, s.value]));
    };

    it("calculates the remaining drying time", async () => {
        const props = {"4.63": 42, "4.64": 25, "4.40": 4, "28.27": 0};

        assert.deepStrictEqual(await getStatistics(props, 2), {
            time: 300, area: 100000, progress: 42, drying_time_left: 10800
        });
        assert.strictEqual((await getStatistics(props, 0)).drying_time_left, 0);
        assert.strictEqual((await getStatistics({...props, "4.64": -1}, 2)).drying_time_left, 0);
        assert.strictEqual((await getStatistics({...props, "28.27": 1}, 2)).drying_time_left, 13500);
    });

    it("only reports what the firmware supports", async () => {
        assert.deepStrictEqual(await getStatistics({"4.63": -1}, 2), {time: 300, area: 100000});
    });
});
