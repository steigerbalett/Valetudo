const ErrorStateValetudoEvent = require("../../valetudo_events/events/ErrorStateValetudoEvent");
const Logger = require("../../Logger");
const MapSegmentationCapability = require("../../core/capabilities/MapSegmentationCapability");
const {BatteryStateAttribute, StatusStateAttribute} = require("../../entities/state/attributes");

/**
 * There are things the firmware can only do for everything that is cleaned instead of for individual segments.
 *
 * With this, a cleanup can be split into multiple runs with something being changed in between them.
 * What to change and for which segments is decided by participants. Without any, all cleanups are started as usual.
 *
 * Changes are only made while the robot is docked and the dock is done with e.g. washing the mops.
 */
class DreameCleanupRunner {
    /**
     * @param {object} options
     * @param {import("./DreameValetudoRobot")} options.robot
     * @param {object} [options.timing] in ms
     * @param {number} [options.timing.tick]
     * @param {number} [options.timing.settle] How long the robot has to be done and docked before we consider a run done
     * @param {number} [options.timing.startTimeout]
     * @param {number} [options.timing.totalTimeout]
     */
    constructor(options) {
        this.robot = options.robot;
        this.timing = Object.assign({}, DEFAULT_TIMING, options.timing);

        /** @type {Array<CleanupParticipant>} */
        this.participants = [];
        this.cleanup = null;
    }

    /**
     * @param {CleanupParticipant} participant
     */
    register(participant) {
        this.participants.push(participant);
    }

    /**
     * @returns {boolean}
     */
    get isActive() {
        return this.cleanup !== null;
    }

    /**
     * @param {CleanupParticipant} participant
     * @returns {{state: string, pending: Array<{value: any, segments: Array<ValetudoMapSegment>}>}}
     */
    getStatus(participant) {
        return {
            state: this.cleanup?.state ?? STATE.IDLE,
            pending: (this.cleanup?.pending ?? []).map(run => {
                return {value: run.values.get(participant), segments: run.segments};
            })
        };
    }

    /**
     * Called by the segment cleaning capability
     *
     * @param {Array<ValetudoMapSegment>} segments
     * @param {StartFunction} startCleanup
     * @param {CleanupOptions} [options]
     * @returns {Promise<void>}
     */
    async cleanSegments(segments, startCleanup, options) {
        this.abandon();
        await this.reset();

        const plans = await this.getPlans(segments, false, options);

        if (plans.size === 0) {
            return startCleanup(segments);
        }

        await this.startCleanup(this.getRuns(segments, plans), startCleanup);
    }

    /**
     * Called by the basic control capability
     *
     * @param {() => Promise<void>} startFullCleanup
     * @param {CleanupOptions} [options]
     * @returns {Promise<void>}
     */
    async start(startFullCleanup, options) {
        if (this.participants.length === 0 || this.isResumable()) {
            return startFullCleanup();
        }

        this.abandon();
        await this.reset();

        const segmentation = this.robot.capabilities[MapSegmentationCapability.TYPE];
        const segments = await segmentation?.getSegments() ?? [];
        const plans = await this.getPlans(segments, true, options);

        if (plans.size === 0) {
            return startFullCleanup();
        }

        const runs = this.getRuns(segments, plans);
        const needsSegmentCleanup = runs.length > 1 || Object.keys(this.getStartOptions(runs[0])).length > 0;

        await this.startCleanup(runs, needsSegmentCleanup ? (s, o) => segmentation.startSegmentAction(s, o) : startFullCleanup);
    }

    /**
     * Called before cleanups that can't be assigned to segments such as zone cleanups
     *
     * @returns {Promise<void>}
     */
    async handleOtherCleanup() {
        this.abandon();
        await this.reset();

        for (const participant of this.participants) {
            await participant.onOtherCleanup?.();
        }
    }

    /**
     * Called if the user stopped the cleanup or sent the robot home.
     * The current run may still finish, but no further ones will be started
     */
    handleAbort() {
        if (this.cleanup?.state === STATE.CLEANING) {
            this.cleanup.pending = [];
            this.cleanup.wasActive = true; // Might have been stopped before we noticed that it started
        } else {
            this.abandon();
        }
    }

    /**
     * @private
     */
    abandon() {
        if (this.cleanup) {
            clearTimeout(this.cleanup.timer);
            this.cleanup.abandoned = true;
            this.cleanup = null;
        }
    }

    /**
     * @private
     * @returns {Promise<void>}
     */
    async reset() {
        for (const participant of this.participants) {
            await participant.reset?.();
        }
    }

    /**
     * @private
     * @param {Array<ValetudoMapSegment>} segments
     * @param {boolean} isFullCleanup
     * @param {CleanupOptions} [options]
     * @returns {Promise<Map<CleanupParticipant, CleanupPlan>>}
     */
    async getPlans(segments, isFullCleanup, options) {
        const plans = new Map();
        let segmentModes = null;

        for (const participant of this.participants) {
            segmentModes = await participant.getSegmentModes?.(options) ?? segmentModes;
        }
        for (const participant of this.participants) {
            const plan = await participant.getPlan({
                segments: segments,
                segmentModes: segmentModes,
                isFullCleanup: isFullCleanup,
                options: options ?? {}
            });

            if (plan) {
                plans.set(participant, plan);
            }
        }

        return plans;
    }

    /**
     * Everything with the same values can be cleaned in one go.
     * This keeps the order of the segments within each run and orders the runs by their first segment
     *
     * @private
     * @param {Array<ValetudoMapSegment>} segments
     * @param {Map<CleanupParticipant, CleanupPlan>} plans
     * @returns {Array<CleanupRun>}
     */
    getRuns(segments, plans) {
        let runs = [{values: new Map(), segments: segments}];

        plans.forEach((plan, participant) => {
            runs = runs.flatMap(run => {
                if (run.segments.length === 0) { // There might be no segments yet
                    return [{values: new Map([...run.values, [participant, plan.defaultValue]]), segments: []}];
                }
                const newRuns = new Map();

                run.segments.forEach(segment => {
                    const value = plan.getValue(segment);
                    const key = JSON.stringify(value);

                    if (!newRuns.has(key)) {
                        newRuns.set(key, {values: new Map([...run.values, [participant, value]]), segments: []});
                    }
                    newRuns.get(key).segments.push(segment);
                });

                return [...newRuns.values()];
            });
        });

        return runs;
    }

    /**
     * @private
     * @param {CleanupRun} run
     * @returns {object}
     */
    getStartOptions(run) {
        return Object.assign({}, ...[...run.values].map(([participant, value]) => participant.getStartOptions?.(value)));
    }

    /**
     * @private
     * @returns {boolean}
     */
    isResumable() {
        return this.ephemeralState.taskStatus !== 0 || this.getRobotStatus()?.value === StatusStateAttribute.VALUE.PAUSED;
    }

    /**
     * @private
     * @returns {{taskStatus: number, mopDockState?: number, autoEmptyDockState?: number}}
     */
    get ephemeralState() {
        // @ts-ignore
        return this.robot.ephemeralState ?? {taskStatus: 0};
    }

    /**
     * @private
     */
    getRobotStatus() {
        return this.robot.state.getFirstMatchingAttributeByConstructor(StatusStateAttribute);
    }

    /**
     * @private
     * @param {Array<CleanupRun>} runs
     * @param {StartFunction} start
     * @returns {Promise<void>}
     */
    async startCleanup(runs, start) {
        const cleanup = {
            state: STATE.STARTING,
            pending: runs,
            start: start,
            startedAt: Date.now(),
            runStartedAt: 0,
            wasActive: false,
            doneSince: null,
            abandoned: false,
            timer: undefined
        };
        this.cleanup = cleanup;

        if ([...runs[0].values].some(([participant, value]) => participant.needsPreparation?.(value))) {
            // This may take minutes. We can't have the API request wait for that
            this.startNextRun(cleanup).catch(e => this.fail(cleanup, e));
        } else {
            try {
                await this.startNextRun(cleanup);
            } catch (e) {
                if (this.cleanup === cleanup) {
                    this.abandon();
                    await this.tryToReset();
                }

                throw e;
            }
        }
    }

    /**
     * @private
     * @param {object} cleanup
     * @returns {Promise<void>}
     */
    async startNextRun(cleanup) {
        const run = cleanup.pending[0];

        for (const [participant, value] of run.values) {
            if (participant.needsPreparation?.(value)) {
                cleanup.state = STATE.PREPARING;
                await participant.prepare(value);
            }

            if (cleanup.abandoned) {
                return;
            }
        }

        cleanup.state = STATE.STARTING;
        for (const [participant, value] of run.values) {
            await participant.apply(value);
        }

        if (cleanup.abandoned) {
            if (!this.isActive) {
                await this.tryToReset();
            }

            return;
        }

        await cleanup.start(run.segments, this.getStartOptions(run));

        cleanup.pending = cleanup.pending.slice(1);
        cleanup.state = STATE.CLEANING;
        cleanup.runStartedAt = Date.now();
        cleanup.wasActive = false;
        cleanup.doneSince = null;
        this.scheduleTick(cleanup);
    }

    /**
     * @private
     * @param {object} cleanup
     */
    scheduleTick(cleanup) {
        clearTimeout(cleanup.timer);

        if (!cleanup.abandoned) {
            cleanup.timer = setTimeout(() => {
                this.tick(cleanup).catch(e => this.fail(cleanup, e));
            }, this.timing.tick);
        }
    }

    /**
     * @private
     * @param {object} cleanup
     * @returns {Promise<void>}
     */
    async tick(cleanup) {
        if (cleanup.abandoned) {
            return;
        }

        const now = Date.now();
        if (now - cleanup.startedAt > this.timing.totalTimeout) {
            throw new Error("Timeout");
        }

        const {taskStatus, mopDockState, autoEmptyDockState} = this.ephemeralState;
        const status = this.getRobotStatus();

        if (taskStatus !== 0 || status?.isActiveState) {
            cleanup.wasActive = true;
        } else if (!cleanup.wasActive && now - cleanup.runStartedAt > this.timing.startTimeout) {
            throw new Error("The robot did not start cleaning");
        }

        const isIdleInDock = (
            status?.value === StatusStateAttribute.VALUE.DOCKED &&
            !BUSY_MOP_DOCK_STATES.includes(mopDockState) &&
            autoEmptyDockState !== 1
        );
        // If there is nothing left to do, it might also have been stopped somewhere in the room
        const isStopped = cleanup.pending.length === 0 && status?.value === StatusStateAttribute.VALUE.IDLE;
        const isDone = cleanup.wasActive && taskStatus === 0 && (isIdleInDock || isStopped);

        if (!isDone) {
            cleanup.doneSince = null;
        } else if (cleanup.doneSince === null) {
            cleanup.doneSince = now;
        } else if (now - cleanup.doneSince >= this.timing.settle) {
            if (cleanup.pending.length === 0) {
                this.abandon();
                await this.reset();

                for (const participant of this.participants) {
                    await participant.onDone?.();
                }

                return;
            }

            const battery = this.robot.state.getFirstMatchingAttributeByConstructor(BatteryStateAttribute);
            if (!battery || battery.level >= MIN_BATTERY_LEVEL) {
                return this.startNextRun(cleanup);
            }
        }

        this.scheduleTick(cleanup);
    }

    /**
     * @private
     * @param {object} cleanup
     * @param {Error} error
     */
    fail(cleanup, error) {
        Logger.error("Error during a cleanup with multiple runs", error);

        if (cleanup.abandoned) {
            return;
        }

        this.abandon();
        this.tryToReset().catch(() => {
            /* never rejects */
        });

        this.robot.valetudoEventStore.raise(new ErrorStateValetudoEvent({
            message: `The cleanup with multiple runs was aborted: ${error?.message}`
        }));
    }

    /**
     * @private
     * @returns {Promise<void>}
     */
    async tryToReset() {
        try {
            if (this.ephemeralState.taskStatus === 0) {
                await this.reset();
            }
        } catch (e) {
            Logger.warn("Could not undo what was changed for the cleanup. Will retry on the next one", e);
        }
    }
}

const STATE = Object.freeze({
    IDLE: "idle",
    PREPARING: "preparing",
    STARTING: "starting",
    CLEANING: "cleaning"
});
DreameCleanupRunner.STATE = STATE;

const MIN_BATTERY_LEVEL = 30;

// washing, returning to wash, washing + refilling, returning to drain, returning to get dry mops
const BUSY_MOP_DOCK_STATES = Object.freeze([1, 3, 5, 6, 7]);

const DEFAULT_TIMING = Object.freeze({
    tick: 5 * 1000,
    settle: 30 * 1000,
    startTimeout: 5 * 60 * 1000,
    totalTimeout: 12 * 60 * 60 * 1000
});

module.exports = DreameCleanupRunner;

/**
 * @typedef {import("../../entities/core/ValetudoMapSegment")} ValetudoMapSegment
 */

/**
 * @typedef {object} CleanupOptions Whatever was requested for this particular cleanup
 */

/**
 * @typedef {(segments?: Array<ValetudoMapSegment>, options?: object) => Promise<void>} StartFunction
 */

/**
 * @typedef {object} CleanupRun
 * @property {Map<CleanupParticipant, any>} values
 * @property {Array<ValetudoMapSegment>} segments
 */

/**
 * @typedef {object} CleanupPlan
 * @property {(segment: ValetudoMapSegment) => any} getValue Segments with different values are cleaned in different runs
 * @property {any} [defaultValue] Used for full cleanups if there are no segments
 */

/**
 * @typedef {object} CleanupParticipant
 *
 * @property {(context: {segments: Array<ValetudoMapSegment>, segmentModes: Object<string, string>|null, isFullCleanup: boolean, options: CleanupOptions}) => Promise<CleanupPlan|null>} getPlan
 *           null if there is nothing to do for this cleanup
 * @property {(value: any) => Promise<void>} apply Called right before each run
 * @property {(options?: CleanupOptions) => Promise<Object<string, string>|null>} [getSegmentModes]
 *           Operation modes by segment ID, if these take precedence over the one selected for the robot
 * @property {(value: any) => object} [getStartOptions] Overrides the options of the segment cleanup
 * @property {(value: any) => boolean} [needsPreparation]
 * @property {(value: any) => Promise<void>} [prepare] For everything that takes longer
 * @property {() => Promise<void>} [reset] Undo everything that should only apply to a single cleanup. Called before each one and once done
 * @property {() => Promise<void>} [onDone] Called after a cleanup was completed or stopped
 * @property {() => Promise<void>} [onOtherCleanup] Called before cleanups that don't consist of segments
 */
