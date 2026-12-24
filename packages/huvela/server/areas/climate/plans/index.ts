/**
 * Operation group `plans` of the `climate` area, server side: its commands and queries, re-exported
 * by the area's entry point (`server/areas/climate/index.ts`), which lists one line per group.
 */
export { PLAN_ORIGIN, actionPlans, activatePlan, climatePlanOrigin, closePlan, getPlan, myPlans, recordOutcome, savePlan } from './plans';
export type { SaveClimatePlan } from './plans';
export { climatePlanChanged, climatePlanHome, invitationPlanLine, onPlanChanged } from './registration';
export { planSources } from './source';
export * as climatePlansInputs from './inputs';
