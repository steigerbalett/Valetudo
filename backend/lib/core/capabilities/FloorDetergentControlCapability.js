const Capability = require("./Capability");
const NotImplementedError = require("../NotImplementedError");

/**
 * Lets the user define what is filled into each detergent tank of the dock and which tank
 * should be used for which floor material
 *
 * @template {import("../ValetudoRobot")} T
 * @extends Capability<T>
 */
class FloorDetergentControlCapability extends Capability {
    /**
     * @returns {Promise<FloorDetergentConfiguration>}
     */
    async getConfiguration() {
        throw new NotImplementedError();
    }

    /**
     * @param {FloorDetergentConfiguration} configuration
     * @returns {Promise<void>}
     */
    async setConfiguration(configuration) {
        throw new NotImplementedError();
    }

    /**
     * @returns {Promise<FloorDetergentStatus>}
     */
    async getStatus() {
        throw new NotImplementedError();
    }

    /**
     * Raw firmware values related to the dock and its detergents.
     * Useful to find out which of them change with e.g. an empty tank
     *
     * @returns {Promise<Object<string, number|string|boolean>>}
     */
    async getDiagnostics() {
        throw new NotImplementedError();
    }

    /**
     * @returns {{tanks: Array<FloorDetergentTank>, materials: Array<FloorDetergentMaterial>}}
     */
    getProperties() {
        return {
            tanks: [],
            materials: []
        };
    }

    getType() {
        return FloorDetergentControlCapability.TYPE;
    }
}

FloorDetergentControlCapability.TYPE = "FloorDetergentControlCapability";

/**
 *  @typedef {string} FloorDetergentTank
 *  @enum {string}
 */
FloorDetergentControlCapability.TANK = Object.freeze({
    A: "a",
    B: "b",
    NONE: "none"
});

/**
 *  @typedef {string} FloorDetergentMaterial
 *  @enum {string}
 */
FloorDetergentControlCapability.MATERIAL = Object.freeze({
    GENERIC: "generic",
    WOOD: "wood",
    TILE: "tile"
});

/**
 *  @typedef {string} FloorDetergentRunState
 *  @enum {string}
 */
FloorDetergentControlCapability.RUN_STATE = Object.freeze({
    IDLE: "idle",
    DRAINING: "draining",
    STARTING: "starting",
    CLEANING: "cleaning"
});

module.exports = FloorDetergentControlCapability;

/**
 * @typedef {object} FloorDetergentTankConfiguration
 * @property {string} label What the user has filled into that tank
 */

/**
 * @typedef {object} FloorDetergentConfiguration
 * @property {boolean} enabled
 * @property {boolean} splitFullCleanup Also split full cleanups by material instead of just segment cleanups
 * @property {boolean} drainOnSwitch Drain the internal water tank of the robot before switching to another tank
 * @property {{a: FloorDetergentTankConfiguration, b: FloorDetergentTankConfiguration}} tanks
 * @property {{generic: FloorDetergentTank, wood: FloorDetergentTank, tile: FloorDetergentTank}} materials
 */

/**
 * @typedef {object} FloorDetergentStatus
 * @property {FloorDetergentRunState} state
 * @property {FloorDetergentTank|null} activeTank
 * @property {Array<{tank: FloorDetergentTank, segmentIds: Array<string>}>} pending
 * @property {object} firmware raw values as reported by the firmware. null if not available
 */
