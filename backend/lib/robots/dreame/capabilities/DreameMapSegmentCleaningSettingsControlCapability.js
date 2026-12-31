const DreameMiotServices = require("../DreameMiotServices");
const FanSpeedControlCapability = require("../../../core/capabilities/FanSpeedControlCapability");
const Logger = require("../../../Logger");
const MapSegmentCleaningSettingsControlCapability = require("../../../core/capabilities/MapSegmentCleaningSettingsControlCapability");
const OperationModeControlCapability = require("../../../core/capabilities/OperationModeControlCapability");
const RobotFirmwareError = require("../../../core/RobotFirmwareError");
const WaterUsageControlCapability = require("../../../core/capabilities/WaterUsageControlCapability");
const {PresetSelectionStateAttribute} = require("../../../entities/state/attributes");
const {sleep} = require("../../../utils/misc");

const VACUUM_2 = DreameMiotServices["GEN2"].VACUUM_2;
const MAP = DreameMiotServices["GEN2"].MAP;

/**
 * The firmware stores these settings together with the map and applies them to full and segment cleanups if enabled.
 *
 * The map contains them as
 *   {[segmentId]: [fan speed, water grade, iterations, order, mode, mopping settings, mop temperature]}
 * but they are written as
 *   [[segmentId, fan speed, water grade, iterations, mode, mopping settings, mop temperature]]
 *
 * We always read, modify and write to leave everything we don't know or offer as it is.
 *
 * The firmware can't do "vacuum then mop" for individual segments. Therefore, we remember which segments should be cleaned
 * like that and clean them separately with these settings disabled and the global ones set to what was configured for the
 * segment. For any cleanup not started by Valetudo, these segments are stored as "vacuum and mop".
 *
 * @extends MapSegmentCleaningSettingsControlCapability<import("../DreameGen2ValetudoRobot")>
 */
class DreameMapSegmentCleaningSettingsControlCapability extends MapSegmentCleaningSettingsControlCapability {
    /**
     * @param {object} options
     * @param {import("../DreameGen2ValetudoRobot")} options.robot
     * @param {Object<string, number>} options.fanSpeeds
     * @param {Object<string, number>} options.waterGrades
     * @param {number} [options.confirmationDelay] in ms
     */
    constructor(options) {
        super(options);

        this.fanSpeeds = options.fanSpeeds;
        this.waterGrades = options.waterGrades;
        this.confirmationDelay = options.confirmationDelay ?? 2000;

        this.robot.cleanupRunner.register(this);
    }

    getProperties() {
        return {
            modes: [...Object.keys(MODES), VACUUM_THEN_MOP],
            fanSpeeds: Object.keys(this.fanSpeeds),
            waterGrades: Object.keys(this.waterGrades),
            iterationCount: {
                min: 1,
                max: MAX_ITERATIONS
            }
        };
    }

    /**
     * @returns {Promise<import("../../../core/capabilities/MapSegmentCleaningSettingsControlCapability").MapSegmentCleaningSettingsConfiguration>}
     */
    async getConfiguration() {
        const rawSettings = this.getRawSettings();
        const vacuumThenMopSegmentIds = this.getVacuumThenMopSegmentIds();

        return {
            // While overridden, it is only disabled temporarily
            enabled: this.stored.override ? true : await this.isEnabled(),
            suspended: this.stored.override !== undefined && Object.keys(this.stored.override).length === 0,
            segments: this.robot.state.map.getSegments().map(segment => {
                const settings = this.parseRawSettings(rawSettings[segment.id]);

                if (
                    settings.mode === PresetSelectionStateAttribute.MODE.VACUUM_AND_MOP &&
                    vacuumThenMopSegmentIds.includes(segment.id)
                ) {
                    settings.mode = VACUUM_THEN_MOP;
                }

                return {
                    id: segment.id,
                    name: segment.name,
                    ...settings
                };
            })
        };
    }

    /**
     * @param {import("../../../core/capabilities/MapSegmentCleaningSettingsControlCapability").MapSegmentCleaningSettingsConfiguration} configuration
     * @returns {Promise<void>}
     */
    async setConfiguration(configuration) {
        this.validateConfiguration(configuration);

        if (this.robot.ephemeralState.taskStatus !== 0) {
            throw new Error("The settings of the segments can't be changed during a cleanup");
        }

        await this.reset();

        const wasEnabled = await this.isEnabled(); // Also fails if the firmware doesn't support any of this
        const rawSettings = this.getRawSettings();
        let hasChanges = false;

        const vacuumThenMopSegmentIds = new Set(this.getVacuumThenMopSegmentIds());

        configuration.segments.forEach(segment => {
            const raw = rawSettings[segment.id];
            const current = this.parseRawSettings(raw);
            let mode = segment.mode;

            if (mode === VACUUM_THEN_MOP) {
                mode = PresetSelectionStateAttribute.MODE.VACUUM_AND_MOP;
                vacuumThenMopSegmentIds.add(segment.id);
            } else {
                vacuumThenMopSegmentIds.delete(segment.id);
            }

            // We only touch what was actually changed, since the firmware supports values in between our presets
            if (segment.fanSpeed !== current.fanSpeed) {
                raw[INDEX.FAN_SPEED] = this.fanSpeeds[segment.fanSpeed];
                hasChanges = true;
            }
            if (segment.waterGrade !== current.waterGrade) {
                raw[INDEX.WATER_GRADE] = this.waterGrades[segment.waterGrade];
                if (raw.length > INDEX.MOPPING_SETTINGS) {
                    raw[INDEX.MOPPING_SETTINGS] &= 0b1111; // Everything else would take precedence over the water grade
                }
                hasChanges = true;
            }
            if (segment.iterations !== current.iterations) {
                raw[INDEX.ITERATIONS] = segment.iterations;
                hasChanges = true;
            }
            if (mode !== current.mode) {
                raw[INDEX.MODE] = MODES[mode];
                hasChanges = true;
            }
        });

        if (hasChanges) {
            await this.writeRawSettings(rawSettings);
        }
        if (configuration.enabled !== wasEnabled) {
            await this.setEnabled(configuration.enabled);
        }

        this.store({
            vacuumThenMop: {
                vendorMapId: this.robot.state.map.metaData.vendorMapId,
                segmentIds: [...vacuumThenMopSegmentIds]
            }
        });
    }

    /**
     * @param {{ignoreSegmentSettings?: boolean}} [options]
     * @returns {Promise<Object<string, string>|null>}
     */
    async getSegmentModes(options) {
        if (options?.ignoreSegmentSettings === true) {
            await this.robot.pollState(); // The presets might have been selected just before this

            return null;
        }

        try {
            const {enabled, segments} = await this.getConfiguration();

            return enabled ? Object.fromEntries(segments.map(s => [s.id, s.mode])) : null;
        } catch (e) {
            Logger.warn("Could not read the cleaning settings of the segments", e);

            return null;
        }
    }

    /**
     * @param {object} context
     * @param {Array<import("../../../entities/core/ValetudoMapSegment")>} context.segments
     * @param {Object<string, string>|null} context.segmentModes
     * @param {{ignoreSegmentSettings?: boolean}} context.options
     * @returns {Promise<import("../DreameCleanupRunner").CleanupPlan|null>}
     */
    async getPlan({segments, segmentModes, options}) {
        if (options.ignoreSegmentSettings === true && await this.isEnabled()) {
            return {getValue: () => SUSPENDED, defaultValue: SUSPENDED};
        }

        if (!segments.some(s => segmentModes?.[s.id] === VACUUM_THEN_MOP)) {
            return null;
        }

        const settings = Object.fromEntries((await this.getConfiguration()).segments.map(s => [s.id, s]));

        return {
            getValue: (segment) => {
                const {mode, fanSpeed, waterGrade, iterations} = settings[segment.id] ?? {};

                return mode === VACUUM_THEN_MOP ? {fanSpeed: fanSpeed, waterGrade: waterGrade, iterations: iterations} : null;
            }
        };
    }

    /**
     * @param {any} value as returned by the plan
     * @returns {{iterations?: number}}
     */
    getStartOptions(value) {
        return typeof value?.iterations === "number" ? {iterations: value.iterations} : {};
    }

    /**
     * @param {any} value as returned by the plan
     * @returns {Promise<void>}
     */
    async apply(value) {
        if (value === SUSPENDED) {
            await this.suspend();
        } else if (value) {
            await this.overrideWithVacuumThenMop(value);
        } else {
            await this.reset();
        }
    }

    /**
     * Have the firmware use the provided settings for everything that is cleaned until reset() is called
     *
     * @param {{fanSpeed: string, waterGrade: string}} settings
     * @returns {Promise<void>}
     */
    async overrideWithVacuumThenMop(settings) {
        if (!this.stored.override) {
            // Persisted, so that we can still restore it if we get restarted during a cleanup
            this.store({override: this.getSelectedPresets()});
        }

        await this.setEnabled(false);
        await this.selectPresets({...settings, operationMode: VACUUM_THEN_MOP});

        // Segment cleanups use what is in the state. Also, this way we won't start with the wrong settings if they got refused
        for (let i = 0; i < MAX_CONFIRMATION_ATTEMPTS; i++) {
            await this.robot.pollState();

            const {operationMode, fanSpeed, waterGrade} = this.getSelectedPresets();
            if (operationMode === VACUUM_THEN_MOP && fanSpeed === settings.fanSpeed && waterGrade === settings.waterGrade) {
                return;
            }

            await sleep(this.confirmationDelay);
        }

        throw new Error("The robot did not confirm the settings for vacuuming and then mopping");
    }

    /**
     * Have the firmware use the globally selected presets for everything that is cleaned until reset() is called
     *
     * @returns {Promise<void>}
     */
    async suspend() {
        if (!this.stored.override) {
            this.store({override: {}}); // The global presets stay as they are, so there's nothing to restore apart from the switch
        }

        await this.setEnabled(false);

        if (await this.isEnabled()) {
            throw new Error("The robot did not confirm that the settings of the segments should not be used");
        }
    }

    /**
     * @returns {Promise<void>}
     */
    async reset() {
        const {override} = this.stored;

        if (override) {
            await this.selectPresets(override);
            await this.setEnabled(true);
            await this.robot.pollState();

            this.store({override: undefined});
        }
    }

    /**
     * @private
     * @returns {{fanSpeed?: string, waterGrade?: string, operationMode?: string}}
     */
    getSelectedPresets() {
        const getPreset = (type) => {
            return this.robot.state.getFirstMatchingAttribute({
                attributeClass: PresetSelectionStateAttribute.name,
                attributeType: type
            })?.value;
        };

        return {
            fanSpeed: getPreset(PresetSelectionStateAttribute.TYPE.FAN_SPEED),
            waterGrade: getPreset(PresetSelectionStateAttribute.TYPE.WATER_GRADE),
            operationMode: getPreset(PresetSelectionStateAttribute.TYPE.OPERATION_MODE)
        };
    }

    /**
     * @private
     * @param {{fanSpeed?: string, waterGrade?: string, operationMode?: string}} presets
     * @returns {Promise<void>}
     */
    async selectPresets(presets) {
        for (const [type, preset] of [
            [OperationModeControlCapability.TYPE, presets.operationMode],
            [FanSpeedControlCapability.TYPE, presets.fanSpeed],
            [WaterUsageControlCapability.TYPE, presets.waterGrade]
        ]) {
            const capability = this.robot.capabilities[type];

            if (capability?.getPresets().includes(preset)) {
                await capability.selectPreset(preset);
            }
        }
    }

    /**
     * @private
     * @returns {Array<string>}
     */
    getVacuumThenMopSegmentIds() {
        const {vacuumThenMop} = this.stored;

        // After switching to a different map, the same IDs would refer to different rooms
        return vacuumThenMop?.vendorMapId === this.robot.state.map.metaData.vendorMapId ? vacuumThenMop?.segmentIds ?? [] : [];
    }

    /**
     * @private
     * @returns {{vacuumThenMop?: {vendorMapId: number, segmentIds: Array<string>}, override?: {fanSpeed?: string, waterGrade?: string, operationMode?: string}}}
     */
    get stored() {
        return this.robot.config.get("robot")?.implementationSpecificConfig?.[CONFIG_KEY] ?? {};
    }

    /**
     * @private
     * @param {object} update
     */
    store(update) {
        const robotConfig = this.robot.config.get("robot");

        this.robot.config.set("robot", {
            ...robotConfig,
            implementationSpecificConfig: {
                ...robotConfig?.implementationSpecificConfig,
                [CONFIG_KEY]: {...this.stored, ...update}
            }
        });
    }

    /**
     * @private
     * @param {boolean} enabled
     * @returns {Promise<void>}
     */
    async setEnabled(enabled) {
        await this.robot.miotHelper.writeProperty(
            VACUUM_2.SIID,
            VACUUM_2.PROPERTIES.SEGMENT_CLEANING_SETTINGS.PIID,
            enabled ? 1 : 0
        );
    }

    /**
     * @returns {Promise<boolean>}
     */
    async isEnabled() {
        const value = await this.robot.miotHelper.readProperty(
            VACUUM_2.SIID,
            VACUUM_2.PROPERTIES.SEGMENT_CLEANING_SETTINGS.PIID
        );

        return value === 1;
    }

    /**
     * @private
     * @returns {Object<string, Array<number>>} a copy
     */
    getRawSettings() {
        const reportedSettings = this.robot.state.map.metaData.dreameSegmentCleaningSettings;

        if (!reportedSettings) {
            throw new Error("The robot did not report the settings of the segments yet");
        }

        return Object.fromEntries(this.robot.state.map.getSegments().map(({id}) => {
            const raw = reportedSettings[id] ?? DEFAULT_SETTINGS;

            if (!Array.isArray(raw) || raw.length <= INDEX.MODE || !raw.every(e => Number.isInteger(e))) {
                throw new Error(`Unknown format of the settings of segment ${id}: ${JSON.stringify(raw)}`);
            }

            return [id, [...raw]];
        }));
    }

    /**
     * @private
     * @param {Array<number>} raw
     * @returns {{mode: string, fanSpeed: string, waterGrade: string, iterations: number}}
     */
    parseRawSettings(raw) {
        let waterGrade = raw[INDEX.WATER_GRADE];

        // If there is anything but the route in here, the firmware uses that instead of the water grade
        const moppingSettings = raw[INDEX.MOPPING_SETTINGS] ?? 0;
        const legacyWaterGrade = (moppingSettings >> 8 & 0b1111) || (moppingSettings >> 4 & 0b1111);
        if (legacyWaterGrade > 0) {
            waterGrade = LEGACY_WATER_GRADES[legacyWaterGrade] ?? waterGrade;
        }

        return {
            mode: Object.keys(MODES).find(k => MODES[k] === raw[INDEX.MODE]) ?? PresetSelectionStateAttribute.MODE.VACUUM_AND_MOP,
            fanSpeed: findClosest(this.fanSpeeds, raw[INDEX.FAN_SPEED]),
            waterGrade: findClosest(this.waterGrades, waterGrade),
            iterations: raw[INDEX.ITERATIONS]
        };
    }

    /**
     * @private
     * @param {Object<string, Array<number>>} rawSettings
     * @returns {Promise<void>}
     */
    async writeRawSettings(rawSettings) {
        const res = await this.robot.sendCommand("action", {
            did: this.robot.deviceId,
            siid: MAP.SIID,
            aiid: MAP.ACTIONS.EDIT.AIID,
            in: [
                {
                    piid: MAP.PROPERTIES.MAP_DETAILS.PIID,
                    value: JSON.stringify({
                        customeClean: Object.entries(rawSettings).map(([id, raw]) => {
                            return [parseInt(id), ...raw.filter((e, i) => i !== INDEX.ORDER)];
                        })
                    })
                }
            ]
        }, {timeout: 5000});

        const result = res?.out?.find?.(e => e.piid === MAP.PROPERTIES.ACTION_RESULT.PIID)?.value;
        if ((res?.code ?? 0) !== 0 || (result ?? 0) !== 0) {
            throw new RobotFirmwareError(`Got error ${result ?? res.code} while saving the settings of the segments`);
        }

        // The settings are part of the map. This way, we know if the firmware really took them over
        for (let i = 0; i < MAX_CONFIRMATION_ATTEMPTS; i++) {
            this.robot.pollMap();
            await sleep(this.confirmationDelay);

            const reportedSettings = this.getRawSettings();
            if (Object.entries(rawSettings).every(([id, raw]) => {
                return raw.every((e, j) => j === INDEX.ORDER || e === reportedSettings[id]?.[j]);
            })) {
                return;
            }
        }

        throw new Error("The robot did not confirm the settings of the segments");
    }

    /**
     * @private
     * @param {any} configuration
     */
    validateConfiguration(configuration) {
        const properties = this.getProperties();
        const knownIds = this.robot.state.map.getSegments().map(s => s.id);

        if (typeof configuration?.enabled !== "boolean" || !Array.isArray(configuration?.segments)) {
            throw new Error("Invalid configuration");
        }

        configuration.segments.forEach(segment => {
            if (
                !knownIds.includes(segment?.id) ||
                !properties.modes.includes(segment.mode) ||
                !properties.fanSpeeds.includes(segment.fanSpeed) ||
                !properties.waterGrades.includes(segment.waterGrade) ||
                !Number.isInteger(segment.iterations) ||
                segment.iterations < properties.iterationCount.min ||
                segment.iterations > properties.iterationCount.max
            ) {
                throw new Error(`Invalid settings for segment '${segment?.id}'`);
            }
        });
    }
}

/**
 * @param {Object<string, number>} presets
 * @param {number} value
 * @returns {string}
 */
function findClosest(presets, value) {
    return Object.keys(presets).reduce((prev, curr) => {
        return Math.abs(presets[curr] - value) < Math.abs(presets[prev] - value) ? curr : prev;
    });
}

const INDEX = Object.freeze({
    FAN_SPEED: 0,
    WATER_GRADE: 1,
    ITERATIONS: 2,
    ORDER: 3,
    MODE: 4,
    MOPPING_SETTINGS: 5
});

const MODES = Object.freeze({
    [PresetSelectionStateAttribute.MODE.VACUUM_AND_MOP]: 2,
    [PresetSelectionStateAttribute.MODE.MOP]: 1,
    [PresetSelectionStateAttribute.MODE.VACUUM]: 0
});

const VACUUM_THEN_MOP = PresetSelectionStateAttribute.MODE.VACUUM_THEN_MOP;
const SUSPENDED = "suspended";
const CONFIG_KEY = "segmentCleaningSettings";

const LEGACY_WATER_GRADES = Object.freeze({1: 5, 2: 16, 3: 27});

// Used by the firmware if there is nothing stored for a segment
const DEFAULT_SETTINGS = Object.freeze([1, 16, 1, 0, 2, 33, 0]);

const MAX_ITERATIONS = 3;
const MAX_CONFIRMATION_ATTEMPTS = 5;

module.exports = DreameMapSegmentCleaningSettingsControlCapability;
