/**
 * Operation group `variable` of the `compensation` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/compensation/index.ts`), which lists one
 * line per group.
 */
export { variableRequestTypes } from './approvals';
export { deliver, recordRecovery, recordSettlement, withdrawAward } from './delivery';
export { classifyNature, publishPlanVersion, recordResults, saveInstrument, saveOverride, savePlan } from './plans';
export { payInputs, registerPayInputs } from './ports';
export { adjustAward, calculateRun, goalResultStream, submitRun, variablePeriods } from './runs';
export { nominateSpot, saveSpotBudget } from './spot';
export { awards, participation, variableWorkspace } from './reads';
export { registerVariableSubjects } from './registration';
export { applyVariableAction, myVariable, variableAction, variableNomination, variableSearch } from './screens';
export type { PlanTerms } from './schema';
