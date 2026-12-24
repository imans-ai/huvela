/**
 * Operation group `cycles` of the `goals` area, server side, re-exported by the area's entry point
 * (`server/areas/goals/index.ts`).
 *
 * - `saveCycle(ctx, { id?, code, name, startsOn, endsOn, parentId?, scope, timeZone, planLockOn,
 *   closingOpensOn, settings? })`: a Goals Steward creates a Goal Cycle (send an idempotency key)
 *   or changes one (send the version read). Settings left out keep their defaults (approval
 *   `none`, weights off, biweekly updates with three days' grace, person goals `restricted`).
 * - `cycles(ctx, {})`, `cycle(ctx, { cycleId })`: the cycles with their phase today in their own
 *   time zone (`planning`, `execution`, `closing`; `closed` once the `closing` group seals one).
 * - For the other groups: `findCycle`, `requireCycle`, `phaseToday`, `cycleToday`,
 *   `checkOwnerInScope` (who may own goals in a cycle) and `hasPerformanceTrait`; the Host
 *   Permissions, subject kinds and typed refusals of the area (`./kinds.ts`).
 *
 * Hidden: phase arithmetic, time zones, the parent's containment and loops, the scope against
 * `org` and the employer structure, eligibility on a date through the people Timelines.
 */
export { cycle, cycleToday, cycleViews, cycles, findCycle, phaseToday, requireCycle, saveCycle } from './cycles';
export type { CycleRow, CycleScope, CycleView, SaveCycleInput } from './cycles';
export { checkOwnerInScope, hasPerformanceTrait } from './scope';
export type { GoalOwner } from './scope';
export {
  APPROVAL_MODES, CYCLE_PHASES, CYCLE_SCOPES, CYCLE_STATES, DEFAULT_SETTINGS, LATE_GOALS, PERSON_VISIBILITIES, SECOND_ASSESSMENTS, UPDATE_CADENCES, phaseOn,
} from './domain/cycle';
export type { ApprovalMode, CyclePhase, CycleScopeKind, CycleSettings, CycleState, UpdateCadence } from './domain/cycle';
export { goalSettings, goalSettingsInput, saveGoalSettings } from './settings';
export {
  GOALS_CONFIDENTIAL, GOALS_CONFIGURE, GOALS_EXPORT, GOALS_INDICATORS, GOALS_MANAGE, GOALS_REOPEN, GOALS_STEWARD_PROFILE, GOALS_USE, goalCycleKind, goalKind,
  goalPlanKind,
} from './kinds';
export { registerCycles } from './registration';
export * as cycleInputs from './inputs';
