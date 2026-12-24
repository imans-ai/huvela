/**
 * Operation group `movements/reorganizations` of the `people` area, client side, re-exported by the
 * area's client entry (`app/areas/people/index.ts`). Never imports `server/`.
 *
 * - `ReorganizationsScreen`: the body of `/huvela/people/reorganizations` (the plans; the one chosen
 *   opens in `ReorganizationPlanner`, the plan on the org canvas: the proposed chart over the
 *   current one or both side by side, steps built from each unit's menu, Enter or a drop and saved
 *   through the plan command, with undo and redo, and the consequences in tabs).
 * - `ReorganizationForm` (a plan's details and heads) and the composables of the routes.
 * - The planner's pure rules in `./planner`: `operationStack` (apply, undo, redo, remove) and
 *   `changedNodes(before, after)`.
 * - Contribution: the Reorganizations section of People settings (who approves a plan).
 */
import { registerPeopleSettingsSection } from '../../frames';
import ReorganizationApproverSection from './ReorganizationApproverSection.vue';

registerPeopleSettingsSection({ id: 'movements-reorganizations.approver', labelKey: 'huvela.people.movements_reorganizations.settings.title', order: 60, component: ReorganizationApproverSection });

export { default as ReorganizationsScreen } from './ReorganizationsScreen.vue';
export { default as ReorganizationForm } from './ReorganizationForm.vue';
export { default as ReorganizationPlanner } from './ReorganizationPlanner.vue';
export {
  useCancelReorganization, useChangeReorganization, usePlanReorganization, useReorganization, useReorganizations, useSubmitReorganization, useWithdrawReorganization,
} from './queries';
export { REORGANIZATION_STATES, STATE_COLORS as REORGANIZATION_STATE_COLORS, treeRows } from './types';
export { NODE_CHANGES as PLAN_NODE_CHANGES, changedNodes as changedPlanNodes, operationStack } from './planner';
export type { NodeChange as PlanNodeChange, OperationStack, PlanStep } from './planner';
export type {
  ChartNode, ChartUnit as PlanChartUnit, PlanIssue, PlanOperation, PlanPayload, PlanStructure, ReorganizationState, ReorganizationSummary, ReorganizationView, UnitChange,
} from './types';
