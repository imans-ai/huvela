/**
 * Operation group `adaptation` of the `occupational-health` area, server side: its commands and
 * queries, re-exported by the area's entry point (`server/areas/occupational-health/index.ts`),
 * which lists one line per group.
 */
export {
  acknowledgePlan, adaptationPlanDetail, adaptationPlans, advancePlan, answerReview, closePlan, endRestriction, openPlan,
  requestAccommodation, requestReview, restrictionsAt, saveAccommodation, saveRestriction,
  measureKind, planKind, restrictionKind, returnKind, reviewKind, teamMeasures,
} from './operations';
export { adaptationJourneyActions, expectReturn, fitnessForReturn, onAbsenceChange, occupationalReturnExpected, rosterConstraints, unfitAtTermination } from './return';
export { exposureConflicts, onProtectedCondition, resolveExposureConflict } from './exposure';
export { teamSafety } from './team';
export { adaptationWorklist } from './worklist';
