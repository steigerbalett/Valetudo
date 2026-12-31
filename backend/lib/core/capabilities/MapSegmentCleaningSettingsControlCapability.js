const Capability = require("./Capability");
const NotImplementedError = require("../NotImplementedError");

/**
 * Lets the user define cleaning settings such as fan speed and water usage for each segment
 *
 * @template {import("../ValetudoRobot")} T
 * @extends Capability<T>
 */
class MapSegmentCleaningSettingsControlCapability extends Capability {
    /**
     * @returns {Promise<MapSegmentCleaningSettingsConfiguration>}
     */
    async getConfiguration() {
        throw new NotImplementedError();
    }

    /**
     * @param {MapSegmentCleaningSettingsConfiguration} configuration
     * @returns {Promise<void>}
     */
    async setConfiguration(configuration) {
        throw new NotImplementedError();
    }

    /**
     * @returns {{modes: Array<string>, fanSpeeds: Array<string>, waterGrades: Array<string>, iterationCount: {min: number, max: number}}}
     */
    getProperties() {
        return {
            modes: [],
            fanSpeeds: [],
            waterGrades: [],
            iterationCount: {
                min: 1,
                max: 1
            }
        };
    }

    getType() {
        return MapSegmentCleaningSettingsControlCapability.TYPE;
    }
}

MapSegmentCleaningSettingsControlCapability.TYPE = "MapSegmentCleaningSettingsControlCapability";

module.exports = MapSegmentCleaningSettingsControlCapability;

/**
 * @typedef {object} MapSegmentCleaningSettings
 * @property {string} id
 * @property {string} [name]
 * @property {string} mode
 * @property {string} fanSpeed
 * @property {string} waterGrade
 * @property {number} iterations
 */

/**
 * @typedef {object} MapSegmentCleaningSettingsConfiguration
 * @property {boolean} enabled Use the settings of the segments instead of the global ones
 * @property {boolean} [suspended] They are enabled but not used for what is being cleaned right now
 * @property {Array<MapSegmentCleaningSettings>} segments
 */
