/**
 * Server entry point of the `approvals` kernel module: Approval Routes, Approval Cases, decisions
 * and Substitutes (ADR 0007). A narrow kernel, not a workflow engine.
 *
 * The module's only public surface (ADR 0010). An area keeps its own request, states and effects,
 * and asks only "who must decide this, in what order, and what did they decide":
 *
 * - Declare a Request Type (`defineRequestType({ key, labelKey, subjectKind, facts, defaultRoute,
 *   batch?, excludeLineManager?, excludedPersons?, soleAuthority?, onResolved })`) and register it
 *   from the area's composition file (`registerRequestType`). `excludedPersons(ctx, { subject,
 *   revision })` computes who may never decide (the preparers of a payroll run's revision).
 *   `onResolved(ctx, resolution)` runs in the deciding transaction when the case closes or is
 *   returned; a throw rolls the decision back.
 * - In the area's command: `openCase(ctx, { requestType, subject, revision, facts, members?,
 *   excludedPersons? })`; the persons it names and those the Request Type computes never decide the
 *   case, not even as a Substitute or by reassignment, and are checked again at every decision. A
 *   new revision of the same subject amends the open case (removing batch members keeps the
 *   decisions; anything else restarts the route). A batch nobody covers whole answers
 *   `not_coverable` with the groups to split it into, and opens nothing. `cancelCase` when the
 *   area's record no longer needs a decision.
 * - Deciders: `decideCase` (outcome, comment, expected version), `withdrawCase`; a manager of
 *   approvals: `reassignStep`, `listCases`, `caseCounts` (by segment: open, blocked, overdue, closed
 *   this month); anyone: `caseTrail`, `pendingApprovals` (a source of
 *   the Inbox), `pendingApprovalCount` and `decidedApprovals` (the Inbox's history).
 * - Before a request is sent: `previewRoute` (the route a case with these facts would start with
 *   and who each stage would ask today, after the same exclusions; it opens nothing), for a form's
 *   consequence panel.
 * - Settings: `listRoutes`, `publishRouteVariant` (an immutable version); `setSubstitute`,
 *   `endSubstitute`, `listSubstitutes`.
 * - While I am away: `setAway` (one Substitute for every Request Type and a period, never a report
 *   of the actor; the Substitute and the actor's line manager are told), `endAway`, `myAway`.
 * - Country Packs: `registerRequiredStage` (from `ports.ts`).
 *
 * Hidden: sequential stages of seats with a quorum (all, any, n); the closed approver vocabulary
 * (line manager at level n, line manager at level n of a relationship a `relationship` fact names,
 * Unit Head of the subject's units or of a unit a `unit` fact names, on a day a `date` fact may
 * name, holders of an Access Profile in scope, a named person) resolved through the people port and
 * the access module when a stage activates; the authority re-check at decision; re-resolution after
 * a management change (`people.management.changed.v1`, with due work of its own for future-dated
 * changes) or a Grant change; the fallback holder of a stage nobody can decide (a stage never
 * approves itself; silence never decides); nobody deciding their own request, with the recorded
 * sole-authority exception; excluded persons, derived only from the subject's anchors and named or
 * computed persons, so a case about a payroll run excludes its preparers and none of the run's
 * members; Substitutes; escalation that adds people and never decides; due dates on the subject's
 * calendar, reminders and expiry through the scheduler; stages a Country Pack requires, validated
 * when a route is published.
 *
 * Not offered: expressions, a graph, a generic request entity, auto-approval, approval by silence or
 * by an empty stage, and the domain states of a request (they are the area's).
 */
export { APPROVER_RULE_KINDS, CONDITION_OPERATORS, FACT_TYPES, checkRoute } from './domain/routes';
export type {
  ApproverRule, ApproverRuleKind, Condition, ConditionOperator, DueRule, FactType, FactValue, Facts, LineManagerOfFactRule, Quorum, RequiredStage,
  RouteDefinition, RouteProblem, StageDefinition, UnitHeadRule,
} from './domain/routes';
export { OUTCOMES } from './domain/cases';
export type { Outcome } from './domain/cases';
export { defineRequestType, registerRequestType, registerRequiredStage, requestType, requestTypes, requiredStagesOf } from './ports';
export type { CaseSubject, RequestType, RequestTypeDefinition, Resolution } from './ports';
export { ACTED_AS, CASE_SEGMENTS, CASE_STATES, OPEN_CASE_STATES, STEP_KINDS, STEP_STATES } from './schema';
export type { ActedAs, CaseSegment, CaseState, StepKind, StepState } from './schema';
export { cancelCase, caseState, decideCase, openCase, reassignStep, withdrawCase } from './cases';
export type { CaseStatus, DecideInput, OpenCaseInput, OpenCaseResult, ReassignInput } from './cases';
export { caseCounts, caseTrail, decidedApprovals, listCases, pendingApprovalCount, pendingApprovals, searchApprovers } from './reads';
export type { CaseCounts, CaseFilter, CaseListInput, CaseListItem, CaseTrailView, DecidedApprovalView, PendingApprovalView, TrailDecision, TrailStep } from './reads';
export { previewRoute } from './preview';
export type { PreviewApprover, PreviewRouteInput, PreviewStage, RoutePreview } from './preview';
export { listRoutes, publishRouteVariant } from './variants';
export type { PublishRouteInput, RequestTypeRoutesView, RouteVariantView, RouteVersionView } from './variants';
export { SUBSTITUTE_STATES, endSubstitute, listSubstitutes, setSubstitute } from './substitutes';
export type { SubstituteInput, SubstituteListInput, SubstituteView } from './substitutes';
export { awayManagerType, awaySubstituteType, endAway, myAway, setAway } from './away';
export type { AwayInput, AwayView, MyAwayView } from './away';
export { caseOutcomeType, casePage, stepAssignedType, stepReminderType } from './notices';
export { managementChanged } from './reactions';
export { caseExpiryWork, reminderWork, reresolveWork, stageDueWork } from './work';
export { approvalCaseKind } from './kinds';
export { demoBatchType, demoExpenseType } from './demo-types';
export { registerApprovals } from './registration';
export * as approvalsInputs from './inputs';
