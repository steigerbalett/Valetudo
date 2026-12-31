const CurrentStatisticsCapability = require("../../../core/capabilities/CurrentStatisticsCapability");

const Logger = require("../../../Logger");
const ValetudoDataPoint = require("../../../entities/core/ValetudoDataPoint");

/**
 * @extends CurrentStatisticsCapability<import("../DreameValetudoRobot") & {ephemeralState?: {mopDockState?: number}}>
 */
class DreameCurrentStatisticsCapability extends CurrentStatisticsCapability {
    /**
     *
     * @param {object} options
     * @param {import("../DreameValetudoRobot") & {ephemeralState?: {mopDockState?: number}}} options.robot
     *
     * @param {object} options.miot_properties
     * @param {object} options.miot_properties.time
     * @param {number} options.miot_properties.time.siid
     * @param {number} options.miot_properties.time.piid
     *
     * @param {object} options.miot_properties.area
     * @param {number} options.miot_properties.area.siid
     * @param {number} options.miot_properties.area.piid
     *
     * @param {{siid: number, piid: number}} [options.miot_properties.progress]
     * @param {{siid: number, piid: number}} [options.miot_properties.dryingProgress]
     * @param {{siid: number, piid: number}} [options.miot_properties.dryingTime]
     * @param {{siid: number, piid: number}} [options.miot_properties.quietDrying]
     */
    constructor(options) {
        super(options);

        this.miot_properties = options.miot_properties;
    }



    /**
     * @return {Promise<Array<ValetudoDataPoint>>}
     */
    async getStatistics() {
        let response;
        try {
            response = await this.robot.miotHelper.readProperties(Object.values(this.miot_properties));
        } catch (e) {
            throw new Error("Failed to fetch total statistics");
        }

        const validResponses = response.filter(elem => {
            return elem?.code === 0;
        });
        const statistics = validResponses
            .map(elem => {
                return this.parseTotalStatisticsMessage(elem);
            })
            .filter(elem => {
                return elem instanceof ValetudoDataPoint;
            });

        const dryingTimeLeft = this.getDryingTimeLeft(validResponses);
        if (dryingTimeLeft !== undefined) {
            statistics.push(new ValetudoDataPoint({
                type: ValetudoDataPoint.TYPES.DRYING_TIME_LEFT,
                value: dryingTimeLeft
            }));
        }

        return statistics;
    }

    /**
     * @private
     * @param {Array<{siid: number, piid: number, value: any}>} messages
     * @returns {number|undefined} in seconds
     */
    getDryingTimeLeft(messages) {
        const getValue = (property) => {
            return messages.find(msg => this.isProperty(msg, property))?.value;
        };
        const progress = getValue(this.miot_properties.dryingProgress);
        const hours = getValue(this.miot_properties.quietDrying) === 1 ? QUIET_DRYING_HOURS : getValue(this.miot_properties.dryingTime);

        if (!Number.isFinite(progress) || !Number.isFinite(hours)) {
            return undefined;
        }

        // Outside of drying, the firmware may still report the last progress
        if (this.robot.ephemeralState?.mopDockState !== MOP_DOCK_STATE_DRYING || progress < 0 || progress > 100) {
            return 0;
        }

        return Math.round((1 - (progress / 100)) * hours * 60 * 60);
    }


    parseTotalStatisticsMessage(msg) {
        if (msg.siid === this.miot_properties.time.siid && msg.piid === this.miot_properties.time.piid) {
            return new ValetudoDataPoint({
                type: ValetudoDataPoint.TYPES.TIME,
                value: msg.value * 60
            });
        } else if (msg.siid === this.miot_properties.area.siid && msg.piid === this.miot_properties.area.piid) {
            return new ValetudoDataPoint({
                type: ValetudoDataPoint.TYPES.AREA,
                value: msg.value * 10000
            });
        } else if (this.isProperty(msg, this.miot_properties.progress)) {
            if (msg.value >= 0 && msg.value <= 100) {
                return new ValetudoDataPoint({
                    type: ValetudoDataPoint.TYPES.PROGRESS,
                    value: msg.value
                });
            }
        } else if (
            !this.isProperty(msg, this.miot_properties.dryingProgress) &&
            !this.isProperty(msg, this.miot_properties.dryingTime) &&
            !this.isProperty(msg, this.miot_properties.quietDrying)
        ) {
            Logger.warn("Unhandled current statistics message", msg);
        }
    }

    /**
     * @private
     * @param {{siid: number, piid: number}} msg
     * @param {{siid: number, piid: number}} [property]
     * @returns {boolean}
     */
    isProperty(msg, property) {
        return property !== undefined && msg.siid === property.siid && msg.piid === property.piid;
    }

    getProperties() {
        return {
            availableStatistics: [
                ValetudoDataPoint.TYPES.TIME,
                ValetudoDataPoint.TYPES.AREA,
                ...(this.miot_properties.progress ? [ValetudoDataPoint.TYPES.PROGRESS] : []),
                ...(this.miot_properties.dryingProgress ? [ValetudoDataPoint.TYPES.DRYING_TIME_LEFT] : [])
            ]
        };
    }
}

const MOP_DOCK_STATE_DRYING = 2;
const QUIET_DRYING_HOURS = 5;

module.exports = DreameCurrentStatisticsCapability;
