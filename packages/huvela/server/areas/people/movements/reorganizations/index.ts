/**
 * Operation group `movements/reorganizations` of the `people` area, server side: Reorganization
 * plans (ADR 0015 item 5), re-exported by the area's entry point. Every read and command needs
 * `huvela.org.manage`.
 *
 * - Commands: `planReorganization` / `changeReorganization` (a draft: effective date, unit
 *   operations, the people who change unit, reporting mode or Cost Allocation, head appointments),
 *   `submitReorganization` (revalidated; one submitted plan per unit; the approver named in People
 *   settings, else HR), `withdrawReorganization`, `cancelReorganization` (an applied plan before its
 *   date). Applying is the effect of the Approval Case (`resolveReorganization`), in one transaction.
 * - Reads: `reorganizationDetail` (the preview: the chart before and after, also as nodes and edges
 *   for the planner's canvas (`structures`), people left in closing units, manager changes, the
 *   access diff with Grants on closing units and a proposal to re-point them, the relationships
 *   whose approvals are resolved again, conflicts and issues) and `listReorganizations`.
 * - The People settings key `movements-reorganizations.approver`.
 * - Events `people.reorganization.applied.v1` and `people.reorganization.cancelled.v1`; it also
 *   publishes `people.management.changed.v1`.
 *
 * Hidden: the chart after computed from the plan; the access diff; revalidation; the
 * one-plan-per-unit rule; the order in which the structure, the people and the heads are written.
 */
export {
  cancelReorganization, changeReorganization, listReorganizations, planReorganization, reorganizationDetail, submitReorganization, withdrawReorganization,
} from './reorganizations';
export type {
  ManagerChange, MoveView, OperationInput, PersonRef, PlanReorganizationInput, ReorganizationSummary, ReorganizationView,
} from './reorganizations';
export { PLAN_UNIT_CHANGES } from './domain/plan';
export type { ChartNode, ChartUnit as PlanChartUnit, PlanIssue, PlanOperation, PlanStructure, PlannedAppointment, StructureEdge as PlanStructureEdge, StructureNode as PlanStructureNode, UnitChange } from './domain/plan';
export { REORGANIZATION_STATES } from './domain/states';
export type { ReorganizationState } from './domain/states';
export type { PlanMove } from './schema';
export { reorganizationApplied, reorganizationCancelled } from './events';
export { REORGANIZATION_REQUEST_TYPE, reorganizationKind } from './kinds';
export { reorganizationRequest } from './request-type';
export { reorganizationApproverSetting } from './settings';
export { registerReorganizations } from './registration';
export * as reorganizationsInputs from './inputs';
