/**
 * Operation group `development` of the `performance` area, server side:
 * Development Plans, their objectives and actions, and the registries other
 * areas contribute action kinds and objective reference kinds through. A Development Plan is not an
 * Action Plan and not a performance-improvement plan. Re-exported by the area's entry point.
 *
 * - Commands: `draftPlan`, `activatePlan`, `acceptPlan`, `saveObjective`, `saveAction`,
 *   `recordActionProgress`, `completePlan`, `cancelPlan`.
 * - Queries: `planFor`, `myPlan`, `teamPlans`, `proposeFromResult` (a proposal from a released
 *   review's competency gaps; nothing is written until confirmed), `developmentOptions`.
 * - Registries (composition only, `performance/ports.ts`): `registerDevelopmentActionKind`,
 *   `registerObjectiveReferenceKind`; a contributed kind's completion event is reconciled
 *   idempotently by reference.
 * - Registration (`registerDevelopment`, the mentor's Involvement Rule, the Person Record tab
 *   "Development"), from the composition file.
 *
 * Hidden: who reads which plan in which role (the Person, their manager today, HR with a Grant, a
 * named mentor for their own actions), who edits a draft, the "manager" owner resolved at every
 * read, derived statuses, one active and one draft plan per Person, the plan travelling with the
 * Person across relationships and its cancellation when the last one ends.
 */
export { DEVELOPMENT_MENTOR_CLASSES, DEVELOPMENT_MENTOR_RULE } from './common';
export { developmentMentorMembers } from './access';
export {
  ACTION_STATES, ACTION_TAGS, OBJECTIVE_KINDS, OBJECTIVE_STATES, OWNER_KINDS, PLAN_STATES, SHIPPED_ACTION_KINDS,
} from './domain/plans';
export type { ActionState, ActionTag, ObjectiveKind, ObjectiveState, OwnerKind, PlanState, Progress } from './domain/plans';
export { acceptPlan, activatePlan, cancelPlan, completePlan, draftPlan, reconcilePlacement } from './plans';
export type { DraftPlanInput, PlacementReport, PlanChanged } from './plans';
export { recordActionProgress, saveAction, saveObjective } from './items';
export type { ItemChanged, ObjectiveInput, ProgressInput, SaveActionInput, SaveObjectiveInput } from './items';
export { proposeFromResult } from './proposals';
export type { Proposal, ProposedObjective } from './proposals';
export { developmentOptions, myPlan, planFor, teamPlans } from './reads';
export type { ActionView, DevelopmentOptions, ObjectiveView, PersonPlans, PlanLens, PlanPerson, PlanView, TeamPlanRow } from './reads';
export { DEVELOPMENT_TAB, developmentTab, registerDevelopment } from './registration';
export * as developmentInputs from './inputs';
