/**
 * Operation group `plans` of the `goals` area, server side (ADR 0110, ADR 0111, ADR 0114),
 * re-exported by the area's entry point.
 *
 * Commands (each refuses with a typed error naming the field; send the version read to change a
 * goal and an idempotency key to draft one):
 * - `draftGoal(ctx, { cycleId, owner, definition, visibility?, accountableRelationshipId?, preset? })`
 * - `editGoal(ctx, { goalId, definition })` → `{ outcome, goal }`: `edited` (free edit), or,
 *   for an active goal after the plan lock, `revised` or `revision_pending` (awaiting approval)
 * - `activateGoal(ctx, { goalId })`, `cancelGoal(ctx, { goalId, reason })`
 * - `reassignGoal(ctx, { goalId, owner?, accountableRelationshipId?, reason })`
 * - `manageAudience(ctx, { goalId, visibility?, contributors?, reporters?, namedViewers? })`
 *
 * Reads: `myGoals(ctx, { cycleId? })`, `goal(ctx, { goalId })`, `collectiveGoals(ctx, { cycleId,
 * unitId? })`, `personGoals(ctx, { personId })` (the Person Record tab `goals.person_goals`).
 *
 * For the other groups of the area: `visibleGoalsWhere(ctx, lens)`, the one condition every read,
 * count and list filters by, and `visibleGoals(ctx, lens)`, which reads goals in the projection the
 * viewer gets; `goalCards` / `goalDetails`; `authorityOver`; the pure progress function
 * (`goalProgress`, `lineProgress`), into which the updates group feeds Readings.
 *
 * Registered by the composition file: the capabilities `huvela.goals.use` (self and manager, write,
 * releasing `performance`) and `huvela.goals.manage` (Grants only), the Involvement Rule
 * `goals.participation` (Contributors, Reporters, named viewers), the Person Record tab.
 *
 * Hidden: free edit against revision, who may edit what, the `performance` trait check, the
 * cycle's scope and phase, plans made on first use, the colleague projection, and Data Class
 * removal by the access module.
 */
export { acknowledgeGoal, activateGoal, cancelGoal, draftGoal, editGoal, findGoal, manageAudience, reassignGoal } from './goals';
export { goalPlanRequest, planApproverMemberships, planForApproval, submitPlan, withdrawPlan } from './plan-lifecycle';
export { acknowledgementReminder, assignmentReminderType, remindAcknowledgement } from './assignment';
export { captureBaseline, planLockWork } from './definitions';
export type { CancelGoalInput, DraftGoalInput, EditGoalInput, GoalRow, ManageAudienceInput, ReassignGoalInput } from './goals';
export { collectiveGoals, goal, goalDetailOf, myGoals, personGoals } from './reads';
export type { DraftableRelationship, MyGoals } from './reads';
export { goalCards, goalDetails } from './views';
export type { GoalCard, GoalDetail, KeyResultView, OwnerView, PersonRef } from './views';
export { visibleGoals, visibleGoalsWhere } from './visibility';
export type { GoalLens, VisibleGoal } from './visibility';
export { authorityOver } from './authority';
export type { Authority } from './authority';
export { goalProgress, lineProgress } from './domain/progress';
export type { GoalProgress, LineProgress, ProgressLine, ProgressReading } from './domain/progress';
export { checkDefinition } from './domain/definition';
export type { DefinitionInput, KeyResultInput } from './domain/definition';
export {
  AMBITIONS, BOUNDS, DIRECTIONS, GOAL_STATES, GOAL_STATUSES, KEY_RESULT_KINDS, OBSERVATION_CADENCES, OWNER_KINDS, PRESETS, VISIBILITIES,
} from './domain/model';
export type { Ambition, GoalState, GoalStatus, KeyResultKind, OwnerKind, Visibility } from './domain/model';
export { GOALS_TAB, PARTICIPATION_ROLES, PARTICIPATION_RULE, goalsTab, participationMembers, registerPlans } from './registration';
export * as planInputs from './inputs';
export { draftGoals, listTemplates, saveTemplate } from './templates';
export type { DraftGoalsInput, TemplateDefinition, TemplateLine } from './templates';
export { goalsToSettle, initialStatus, retryInitial, retryInitialGoals, reverseInitial, settlementStatus, startInitial } from './journey-work';
export { activateImportedPlans, goalImportSheets } from './import-sheets';
export { comment, commentInput, retractComment, retractCommentInput, saveInitiative, saveInitiativeInput } from './follow-up';
