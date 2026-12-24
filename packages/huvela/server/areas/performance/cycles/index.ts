/**
 * Operation group `cycles` of the `performance` area, server side (build order item 2): calendar
 * Review Cycles, their eligibility rule over the typed relationship predicates, the population
 * preview with reasons, and the launch that opens and pins each review. Re-exported by the area's
 * entry point.
 *
 * Commands `saveCycleDraft`, `launchCycle`, `cancelCycle`; queries `previewPopulation`,
 * `cyclePopulation`, `cycles`, `cycle`, `cycleReviews`.
 *
 * Anchored enrolment: the core anchors of the `ReviewAnchor` registry, the sweep of an active
 * programme, the reactions to a relationship confirmed, changed or cancelled, and the opening of a
 * pending review on its day, each called from the group's composition file; pure `reconcile`,
 * `stageDates` and the anchor dates.
 */
export { POPULATION_WARNINGS, evaluatePopulation, populationHash } from './eligibility';
export type { Candidate, EligibilityRule, ExcludedEntry, IncludedEntry, Population, PopulationExclusion, PopulationWarning } from './eligibility';
export { cancelCycle, cycle, cyclePopulation, cycleReviews, cycles, launchCycle, previewPopulation, saveCycleDraft } from './cycles';
export type {
  CycleReviewRow, CycleView, EligibilityInput, ExcludedPopulationEntry, PopulationEntry, PopulationPreview, SaveCycleDraftInput, ScheduleInput,
} from './cycles';
export { cycleLaunched } from './events';
export { ADMISSION_ANCHOR, ANNIVERSARY_ANCHOR, CORE_ANCHORS, TRIAL_TERM_END_ANCHOR, admissionAnchor, anniversaryAnchor, trialTermEndAnchor } from './anchors';
export { admissionAnchorDate, anchorMonth, anniversariesAround, monthBounds, reconcile, stageDates, trialOccurrence } from './domain/anchors';
export type { EnrolledOccurrence, EnrolmentPlan } from './domain/anchors';
export {
  cancelPendingOf, openEnrolledReview, programmeSweepWork, reviewOpensWork, stopSweep, sweepProgramme, syncRelationshipEnrolment,
} from './enrolment';
export type { SweepReport } from './enrolment';
export { ACKNOWLEDGEMENTS, CONCLUSION_STATES, CYCLE_ORIGINS, CYCLE_STATES, RATING_OUTCOMES, REVIEW_FLAGS, REVIEW_STATES } from './schema';
export type { Acknowledgement, ConclusionState, CycleOrigin, CycleState, RatingOutcome, ReviewFlag, ReviewState } from './schema';
export * as cyclesInputs from './inputs';
