/**
 * Client entry point of the `approvals` kernel module (ADR 0007). Never imports `server/`
 * (ADR 0010); the response types in `./forms` mirror the routes under `/api/huvela/ui/approvals/`.
 *
 * - Reads: `useMyApprovals` (the steps waiting for the viewer, for the Inbox), `useCaseTrail`,
 *   `useCases`, `useCaseCounts` (by segment, for the cases page's bar), `useRoutes`,
 *   `useSubstitutes`, `useMyAway`, `useApproverSearch`. The two lists take a list state
 *   (`CASE_LIST_FILTERS`, `SUBSTITUTE_FILTERS` and their defaults).
 * - Components: `CaseView` (a case's page: what is asked, the route as a stage track with the
 *   decision form docked under the current stage, and the decision trail), `CaseTrack` (a case's
 *   route as a compact stage track linking to the case page, for the request's own page),
 *   `DecisionPanel` (the decision form alone), `RouteFlowEditor` (the route editor: a draft
 *   drawn as conditions, sortable stage cards and the fallback holder, edited in a side form and
 *   published after a before-and-after pane), `RouteView` (a route read on its own, on the same
 *   stage track as the case page), `SubstituteForm` and `AwayForm` (slideovers).
 * - Words: `stageName`, `ruleText`, `quorumText`, `useRouteWords`; `caseStages` (a case's route as
 *   stage-track stages); `routeStages` (a route on its own as a read-only stage track),
 *   `stageSummary`, `conditionsText`, `expiryText`, `ruleInWords`, `lockReason`; `routeDiff`
 *   (what a version changes against another, as `DiffPane` groups).
 * - The Inbox: its approval steps are drawn in the reading pane by `InboxApprovalPane` (the case
 *   view) and, but for a sole-authority step (which asks for a statement), approved with no input
 *   through the decide route.
 */
import { inboxRenderers } from '../inbox';
import InboxApprovalPane from './InboxApprovalPane.vue';

export {
  CASE_LIST_DEFAULTS, CASE_LIST_FILTERS, SUBSTITUTE_DEFAULTS, SUBSTITUTE_FILTERS, SUBSTITUTE_STATES, useApproverSearch, useCaseCounts, useCaseTrail, useCases,
  useMyApprovals, useMyAway, useRoutes, useSubstitutes,
} from './queries';
export { CASE_FILTERS, CASE_SEGMENTS, CASE_STATES, SEGMENT_LOOK, factName, factValue, quorumText, ruleText, segmentOf, stageName } from './forms';
export type {
  ApproverRule, AwayRow, CaseCounts, CaseFilter, CaseRow, CaseSegment, CaseState, CaseStatus, CaseTrail, Condition, PendingApprovalRow, RequestTypeRoutes,
  RouteDefinition, RouteVersionRow, StageDefinition, SubstituteRow,
} from './forms';
export { caseStages } from './track';
export type { CaseStage } from './track';
export { conditionsText, expiryText, lockReason, routeDiff, routeStages, ruleInWords, stageSummary } from './route-flow';
export type { RequiredStages, RoutePart, RouteSnapshot, RouteStage, RouteStart, RouteWords, StageSummary } from './route-flow';
export { useRouteWords } from './words';
export { default as CaseView } from './CaseView.vue';
export { default as CaseTrack } from './CaseTrack.vue';
export { default as DecisionPanel } from './DecisionPanel.vue';
export { default as RouteFlowEditor } from './RouteFlowEditor.vue';
export { default as RouteView } from './RouteView.vue';
export { default as SubstituteForm } from './SubstituteForm.vue';
export { default as AwayForm } from './AwayForm.vue';

inboxRenderers.register({
  source: 'approvals.pending_steps',
  pane: InboxApprovalPane,
  bulkApprovable: true,
  approval: item => (item.kind === 'approval' && item.approval.stepKind !== 'sole_authority'
    ? {
        path: `/api/huvela/ui/approvals/cases/${item.approval.caseId}/decide`,
        input: { outcome: 'approved', comment: null, statement: null },
        expectedVersion: item.version,
      }
    : null),
});
