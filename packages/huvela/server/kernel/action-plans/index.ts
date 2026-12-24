/**
 * Server entry point of the `action-plans` kernel module: the Action Plan shared by `compensation`,
 * `climate` and `insights` (ADR 0172). A plan has a title, an Origin Kind and reference, a scope,
 * an owner and dates; its actions each have an owner and a due date and are backed by a Task of the
 * `tasks` kernel; Plan Updates record progress; its states are `draft → active → completed |
 * not_pursued | cancelled`. One shared view lists every Origin Kind's plans the viewer may see,
 * with the summaries `safety` registers for its own Actions. Being listed opens nothing.
 *
 * The module's only public surface (ADR 0010):
 *
 * - From an area's composition file: `registerOriginKind({ code, labelKey, managePermission,
 *   visible(ctx, plan) → SQL | boolean, dataClass, activationGuard(ctx, plan), retention,
 *   href(plan), taskCompletesAction? })` and `registerActionSummarySource({ key, labelKey,
 *   summaries(ctx, filter) })`. Codes are `<module folder>.<snake_case>`. The area keeps the
 *   finding's fields in its own table, keyed by the plan's id.
 * - Commands: `draftPlan` (inside the Origin Kind's own command), `activatePlan` (the Origin Kind's
 *   guard runs in the activating transaction), `addAction`, `rescheduleAction`, `completeAction`,
 *   `dropAction`, `recordPlanUpdate`, `closePlan(ctx, { planId, outcome: 'completed' |
 *   'not_pursued' | 'cancelled', reason? })` (`not_pursued` needs the reason).
 * - Queries: `plan(ctx, { planId })`, `plans(ctx, filter)` (the shared view), `myActions(ctx)`, and
 *   `actionOwners(ctx, { planId, text })`, the owner picker of whoever manages the plan.
 * - The event `action-plans.plan.changed.v1` (`planChanged`): ids, Origin Kind and state, no text.
 *
 * Who: a plan is seen by those its Origin Kind's predicate lets through (holding the class
 * Permission when its Data Class is sensitive) and by its owner; it is managed by those who see it
 * and hold the Origin Kind's Permission, and by its owner; an action owner sees the plan's summary
 * and their own action only, and completes it. The kernel's routes need `huvela.self.use` and leave
 * the rest to these rules.
 *
 * Hidden: the per-row visibility evaluation, in SQL with the read; the Checklist and Task behind
 * each action (held back while the plan is a draft, released on activation, rescheduled, cancelled
 * when the action is dropped); that completing a Task never closes an action where the Origin Kind
 * says so; reminders (the `tasks` module's overdue notices) and overdue, computed when read on the
 * plan's Legal Entity's time zone.
 */
export { ACTION_STATES, PLAN_OUTCOMES, PLAN_STATES, SCOPE_KINDS, UPDATE_STATUSES } from './schema';
export type { ActionState, PlanOutcome, PlanState, ScopeKind, UpdateStatus } from './schema';
export { registerActionSummarySource, registerOriginKind } from './registry';
export type { ActionSummary, ActionSummarySource, ActivationRefusal, OriginKind, PlanColumns, PlanFacts, PlanScope, SummaryFilter } from './registry';
export { activatePlan, addAction, closePlan, completeAction, draftPlan, dropAction, recordPlanUpdate, rescheduleAction } from './plans';
export type { ActionStatus, AddActionInput, ClosePlanInput, DraftPlanInput, PlanStatus, RecordPlanUpdateInput, RescheduleActionInput } from './plans';
export { actionOwners, myActions, plan, plans } from './reads';
export type { ActionOwnerMatch, ActionView, MyActionView, PersonRef, PlanUpdateView, PlanView, PlansFilter, Progress, SharedRow } from './reads';
export { planChanged } from './events';
export { actionPlanActionKind, actionPlanKind } from './kinds';
export { registerActionPlans } from './registration';
export * as actionPlansInputs from './inputs';
