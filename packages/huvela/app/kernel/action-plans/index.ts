/**
 * Client entry point of the `action-plans` kernel module (ADR 0172): what pages and other client
 * code may import. Never imports `server/` (ADR 0010); the response types in `./types` mirror the
 * routes under `/api/huvela/ui/action-plans/`.
 *
 * The module has no page of its own: an Origin Kind's area embeds these on its pages, beside the
 * finding it keeps (`/huvela/climate/plans/[id]`, `/huvela/insights/action-plans`).
 *
 * - `ActionPlanView`: one plan, its actions (`ActionPlanActions`) and its Plan Updates, with the
 *   forms of whoever manages it (activate, add an action, `PlanUpdateForm`, close) and, for an
 *   action owner, the summary and their own actions.
 * - `ActionPlansList`: the shared view, every plan the viewer may see with other areas' actions
 *   beside them, optionally within some Origin Kinds.
 * - Reads and commands: `usePlan`, `useSharedPlans`, `useMyActions`, `useActionOwnerSearch`,
 *   `usePlanCommands`, `useActionCommands`.
 */
export { useActionCommands, useActionOwnerSearch, useMyActions, usePlan, usePlanCommands, useSharedPlans } from './queries';
export {
  ACTION_STATES, LIST_STATUSES, PLAN_OUTCOMES, PLAN_STATES, UPDATE_STATUSES, actionBadge, planStateColor, progressPercent, updateStatusColor, updateStatusIcon,
} from './types';
export type {
  ActionState, ActionStatus, ActionView, ListStatus, MyActionView, PersonMatch, PersonRef, PlanAccess, PlanOutcome, PlanScope, PlanState, PlanStatus,
  PlanUpdateView, PlanView, Progress, SharedRow, UpdateStatus,
} from './types';
export { default as ActionPlanActions } from './ActionPlanActions.vue';
export { default as ActionPlansList } from './ActionPlansList.vue';
export { default as ActionPlanView } from './ActionPlanView.vue';
export { default as PlanUpdateForm } from './PlanUpdateForm.vue';
