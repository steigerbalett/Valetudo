const DreameCleanupRunner = require("../DreameCleanupRunner");
const DreameMiotServices = require("../DreameMiotServices");
const FloorDetergentControlCapability = require("../../../core/capabilities/FloorDetergentControlCapability");
const Logger = require("../../../Logger");
const {MapLayer} = require("../../../entities/map");
const {PresetSelectionStateAttribute, StatusStateAttribute} = require("../../../entities/state/attributes");
const {sleep} = require("../../../utils/misc");

const TANK = FloorDetergentControlCapability.TANK;
const MATERIAL = FloorDetergentControlCapability.MATERIAL;
const RUN_STATE = FloorDetergentControlCapability.RUN_STATE;

const VACUUM_2 = DreameMiotServices["GEN2"].VACUUM_2;
const MISC_STATES = DreameMiotServices["GEN2"].MISC_STATES;
const MOP_EXPANSION = DreameMiotServices["GEN2"].MOP_EXPANSION;

/**
 * The firmware only knows two dock-wide switches, one per tank. It has no concept of per-segment detergents.
 *
 * Therefore, segments are cleaned in one run per tank, with the tank being selected by their floor material.
 *
 * @extends FloorDetergentControlCapability<import("../DreameGen2ValetudoRobot")>
 */
class DreameFloorDetergentControlCapability extends FloorDetergentControlCapability {
    /**
     * @param {object} options
     * @param {import("../DreameGen2ValetudoRobot")} options.robot
     * @param {number} [options.drainTime] in ms
     */
    constructor(options) {
        super(options);

        this.drainTime = options.drainTime ?? DEFAULT_DRAIN_TIME;

        /** @type {import("../../../core/capabilities/FloorDetergentControlCapability").FloorDetergentTank|null} */
        this.activeTank = null;
        this.pendingDiagnostics = null;

        this.robot.cleanupRunner.register(this);
    }

    getProperties() {
        return {
            tanks: [TANK.A, TANK.B, TANK.NONE],
            materials: [MATERIAL.GENERIC, MATERIAL.WOOD, MATERIAL.TILE]
        };
    }

    async getConfiguration() {
        return this.config;
    }

    /**
     * @private
     * @returns {import("../../../core/capabilities/FloorDetergentControlCapability").FloorDetergentConfiguration}
     */
    get config() {
        const stored = this.robot.config.get("robot")?.implementationSpecificConfig?.[CONFIG_KEY] ?? {};

        return {
            enabled: stored.enabled ?? false,
            splitFullCleanup: stored.splitFullCleanup ?? true,
            drainOnSwitch: stored.drainOnSwitch ?? true,
            tanks: {
                a: {label: stored.tanks?.a?.label ?? ""},
                b: {label: stored.tanks?.b?.label ?? ""}
            },
            materials: {
                generic: TANK.A,
                wood: TANK.A,
                tile: TANK.A,
                ...stored.materials
            }
        };
    }

    /**
     * @param {import("../../../core/capabilities/FloorDetergentControlCapability").FloorDetergentConfiguration} configuration
     * @returns {Promise<void>}
     */
    async setConfiguration(configuration) {
        const newConfig = DreameFloorDetergentControlCapability.SANITIZE_CONFIGURATION(configuration);

        if (this.robot.cleanupRunner.isActive) {
            throw new Error("The detergent configuration can't be changed while a cleanup is running");
        }

        if (newConfig.enabled) {
            const firmware = await this.readFirmwareValues();

            if (firmware.tankA === null || firmware.tankB === null) {
                throw new Error("This firmware does not provide the switches for the two detergent tanks");
            }

            await this.selectTank(newConfig.materials.generic);
        }

        const robotConfig = this.robot.config.get("robot");
        this.robot.config.set("robot", {
            ...robotConfig,
            implementationSpecificConfig: {
                ...robotConfig?.implementationSpecificConfig,
                [CONFIG_KEY]: newConfig
            }
        });
    }

    async getStatus() {
        const {state, pending} = this.robot.cleanupRunner.getStatus(this);

        return {
            state: state === DreameCleanupRunner.STATE.PREPARING ? RUN_STATE.DRAINING : state,
            activeTank: this.activeTank,
            pending: pending.map(({value, segments}) => {
                return {tank: value ?? null, segmentIds: segments.map(s => s.id)};
            }),
            firmware: await this.readFirmwareValues()
        };
    }

    /**
     * It is not known if and how the firmware reports the state of each tank individually.
     * This only reads. Properties the firmware doesn't know are left out
     *
     * @returns {Promise<Object<string, number|string|boolean>>}
     */
    async getDiagnostics() {
        if (!this.pendingDiagnostics) {
            this.pendingDiagnostics = this.readDiagnostics().finally(() => {
                this.pendingDiagnostics = null;
            });
        }

        return this.pendingDiagnostics;
    }

    /**
     * @private
     * @returns {Promise<Object<string, number|string|boolean>>}
     */
    async readDiagnostics() {
        const properties = DIAGNOSTIC_RANGES.flatMap(({siid, maxPiid}) => {
            return Array.from({length: maxPiid}, (_, i) => ({siid: siid, piid: i + 1}));
        }).concat(DIAGNOSTIC_PROPERTIES);
        /** @type {Object<string, number|string|boolean>} */
        const values = {};

        for (let i = 0; i < properties.length; i += DIAGNOSTIC_CHUNK_SIZE) {
            const chunk = properties.slice(i, i + DIAGNOSTIC_CHUNK_SIZE);
            const res = await this.robot.miotHelper.readProperties(chunk);

            chunk.forEach((p, j) => {
                const value = res[j]?.code === 0 ? res[j].value : undefined;

                if (["number", "boolean"].includes(typeof value)) {
                    values[`${p.siid}.${p.piid}`] = value;
                } else if (typeof value === "string") {
                    values[`${p.siid}.${p.piid}`] = value.slice(0, MAX_DIAGNOSTIC_STRING_LENGTH);
                }
            });
        }

        return values;
    }

    /**
     * @private
     * @returns {Promise<Object<string, number | null>>}
     */
    async readFirmwareValues() {
        const keys = Object.keys(FIRMWARE_PROPERTIES);
        const res = await this.robot.miotHelper.readProperties(keys.map(k => FIRMWARE_PROPERTIES[k]));

        return Object.fromEntries(keys.map((k, i) => {
            return [k, res[i]?.code === 0 ? res[i].value ?? null : null];
        }));
    }

    /**
     * @private
     * @param {import("../../../core/capabilities/FloorDetergentControlCapability").FloorDetergentTank} tank
     * @returns {Promise<void>}
     */
    async selectTank(tank) {
        const currentValues = await this.readFirmwareValues();
        const newValues = {
            tankA: tank === TANK.A ? TANK_A_ON : 0,
            tankB: tank === TANK.B ? TANK_B_EVERY_WASH : 0,
            mopWithDetergent: tank === TANK.NONE ? 0 : 1,
            ...(tank === TANK.NONE ? {} : {washWithDetergent: 1})
        };
        const changes = Object.keys(newValues).filter(k => {
            return currentValues[k] !== null && currentValues[k] !== newValues[k];
        });

        if (changes.length > 0) {
            await this.robot.miotHelper.writeProperties(changes.map(k => {
                return {...FIRMWARE_PROPERTIES[k], value: newValues[k]};
            }));
        }

        if (tank === TANK.B) {
            await this.enablePetDetection();
        }

        this.activeTank = tank;
        Logger.info(`Selected detergent tank: ${tank}`);
    }

    /**
     * Tank B is meant for pet odor cleaners.
     * The firmware silently ignores it unless the AI settings say that there might be pets
     *
     * @private
     * @returns {Promise<void>}
     */
    async enablePetDetection() {
        const [res] = await this.robot.miotHelper.readProperties([AI_SETTINGS]);

        if (res?.code !== 0 || !Number.isInteger(res.value)) {
            Logger.warn("Could not check if pet detection is enabled. Tank B might not be used without it");
        } else if ((res.value & PET_DETECTION_MASK) === 0) {
            await this.robot.miotHelper.writeProperties([{...AI_SETTINGS, value: res.value | PET_DETECTION_MASK}]);
            Logger.info("Enabled pet detection, because the firmware doesn't use tank B without it");
        }
    }

    /**
     * @param {object} context
     * @param {Array<import("../../../entities/core/ValetudoMapSegment")>} context.segments
     * @param {Object<string, string>|null} context.segmentModes
     * @param {boolean} context.isFullCleanup
     * @returns {Promise<import("../DreameCleanupRunner").CleanupPlan|null>}
     */
    async getPlan({segments, segmentModes, isFullCleanup}) {
        const {splitFullCleanup, materials} = this.config;

        if (!this.isRelevant(segmentModes, segments)) {
            return null;
        }

        if (isFullCleanup && !splitFullCleanup) {
            return {getValue: () => materials.generic, defaultValue: materials.generic};
        }

        const segmentMaterials = Object.fromEntries(this.robot.state.map.getSegments().map(s => [s.id, s.material]));
        const getTank = (segment) => {
            if (segmentModes?.[segment.id] === PresetSelectionStateAttribute.MODE.VACUUM) {
                return null;
            }

            switch (segmentMaterials[segment.id]) {
                case MapLayer.MATERIAL.CARPET:
                case MapLayer.MATERIAL.CARPET_LOW:
                case MapLayer.MATERIAL.CARPET_HIGH:
                    return null;
                case MapLayer.MATERIAL.WOOD:
                case MapLayer.MATERIAL.WOOD_HORIZONTAL:
                case MapLayer.MATERIAL.WOOD_VERTICAL:
                    return materials.wood;
                case MapLayer.MATERIAL.TILE:
                    return materials.tile;
                default:
                    return materials.generic;
            }
        };
        // Neither carpets nor segments that are only vacuumed get mopped, meaning that these can be part of any run
        const fallbackTank = segments.map(s => getTank(s)).find(t => t !== null) ?? materials.generic;

        return {
            getValue: (segment) => getTank(segment) ?? fallbackTank,
            defaultValue: materials.generic
        };
    }

    /**
     * @param {string} tank
     * @returns {boolean}
     */
    needsPreparation(tank) {
        const config = this.config;
        const previousTank = this.activeTank ?? config.materials.generic;

        return (
            config.drainOnSwitch &&
            previousTank !== tank &&
            this.robot.state.getFirstMatchingAttributeByConstructor(StatusStateAttribute)?.value === StatusStateAttribute.VALUE.DOCKED
        );
    }

    /**
     * @returns {Promise<void>}
     */
    async prepare() {
        try {
            await this.robot.miotHelper.executeAction(
                VACUUM_2.SIID,
                VACUUM_2.ACTIONS.MOP_DOCK_INTERACT.AIID,
                [{piid: VACUUM_2.PROPERTIES.ADDITIONAL_CLEANUP_PROPERTIES.PIID, value: "7,1"}]
            );
            await sleep(this.drainTime);
        } catch (e) {
            Logger.warn("Could not drain the internal water tank before switching detergents", e);
        }
    }

    /**
     * @param {string} tank
     * @returns {Promise<void>}
     */
    async apply(tank) {
        await this.selectTank(tank);
    }

    /**
     * @returns {Promise<void>}
     */
    async onDone() {
        if (this.config.enabled) {
            await this.selectTank(this.config.materials.generic);
        }
    }

    /**
     * @returns {Promise<void>}
     */
    async onOtherCleanup() {
        if (this.isRelevant()) {
            await this.selectTank(this.config.materials.generic);
        }
    }

    /**
     * @private
     * @param {Object<string, string>|null} [segmentModes]
     * @param {Array<import("../../../entities/core/ValetudoMapSegment")>} [segments]
     * @returns {boolean}
     */
    isRelevant(segmentModes, segments) {
        if (!this.config.enabled) {
            return false;
        }

        if (segmentModes && segments) {
            return segments.length === 0 || segments.some(s => {
                return segmentModes[s.id] !== PresetSelectionStateAttribute.MODE.VACUUM;
            });
        }

        const operationMode = this.robot.state.getFirstMatchingAttribute({
            attributeClass: PresetSelectionStateAttribute.name,
            attributeType: PresetSelectionStateAttribute.TYPE.OPERATION_MODE
        });

        return operationMode?.value !== PresetSelectionStateAttribute.MODE.VACUUM;
    }

    /**
     * @param {any} input
     * @returns {import("../../../core/capabilities/FloorDetergentControlCapability").FloorDetergentConfiguration}
     */
    static SANITIZE_CONFIGURATION(input) {
        const sanitizeTank = (tank) => {
            const label = tank?.label ?? "";

            if (typeof label !== "string") {
                throw new Error("Invalid tank label");
            }

            return {label: label.trim().slice(0, MAX_LABEL_LENGTH)};
        };
        const sanitizeMaterial = (tank) => {
            if (!Object.values(TANK).includes(tank)) {
                throw new Error(`Invalid tank '${tank}'`);
            }

            return tank;
        };

        return {
            enabled: input?.enabled === true,
            splitFullCleanup: input?.splitFullCleanup === true,
            drainOnSwitch: input?.drainOnSwitch === true,
            tanks: {
                a: sanitizeTank(input?.tanks?.a),
                b: sanitizeTank(input?.tanks?.b)
            },
            materials: {
                generic: sanitizeMaterial(input?.materials?.generic),
                wood: sanitizeMaterial(input?.materials?.wood),
                tile: sanitizeMaterial(input?.materials?.tile)
            }
        };
    }
}

const CONFIG_KEY = "floorDetergents";
const MAX_LABEL_LENGTH = 40;

const TANK_A_ON = 1;
// 1 would be once per week on the weekday before the one on which it was written
const TANK_B_EVERY_WASH = 2;
const PET_DETECTION_MASK = 0b00010000;

const AI_SETTINGS = Object.freeze({siid: VACUUM_2.SIID, piid: VACUUM_2.PROPERTIES.AI_CAMERA_SETTINGS.PIID});
const DIAGNOSTIC_CHUNK_SIZE = 10;
const MAX_DIAGNOSTIC_STRING_LENGTH = 1500;
const DIAGNOSTIC_RANGES = Object.freeze([
    {siid: DreameMiotServices["GEN2"].DETERGENT.SIID, maxPiid: 10},
    {siid: MISC_STATES.SIID, maxPiid: 80},
    {siid: MOP_EXPANSION.SIID, maxPiid: 150}
]);
const DIAGNOSTIC_PROPERTIES = Object.freeze([
    AI_SETTINGS,
    {siid: VACUUM_2.SIID, piid: VACUUM_2.PROPERTIES.MOP_DOCK_SETTINGS.PIID},
    {siid: VACUUM_2.SIID, piid: VACUUM_2.PROPERTIES.MOP_DOCK_DETERGENT.PIID},
    {siid: VACUUM_2.SIID, piid: VACUUM_2.PROPERTIES.MISC_TUNABLES.PIID}
]);

const DEFAULT_DRAIN_TIME = 200 * 1000;

const FIRMWARE_PROPERTIES = Object.freeze({
    tankA: {siid: MOP_EXPANSION.SIID, piid: MOP_EXPANSION.PROPERTIES.DETERGENT_TANK_A.PIID},
    tankB: {siid: MOP_EXPANSION.SIID, piid: MOP_EXPANSION.PROPERTIES.DETERGENT_TANK_B.PIID},
    mopWithDetergent: {siid: MOP_EXPANSION.SIID, piid: MOP_EXPANSION.PROPERTIES.MOP_WITH_DETERGENT.PIID},
    washWithDetergent: {siid: VACUUM_2.SIID, piid: VACUUM_2.PROPERTIES.MOP_DOCK_DETERGENT.PIID},
    tankType: {siid: MISC_STATES.SIID, piid: MISC_STATES.PROPERTIES.DOCK_DETERGENT_TANK_TYPE.PIID}
});

module.exports = DreameFloorDetergentControlCapability;
