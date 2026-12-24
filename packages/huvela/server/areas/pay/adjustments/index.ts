/**
 * Operation group `adjustments` of the `pay` area, server side (ADR 0170).
 * Re-exported by the area's entry point.
 *
 * - Collective Adjustments: `planCollectiveAdjustment` (from an approved readjustment Clause Version
 *   and a Legal Entity of its scope; the pack port `pay.adjustment.planRows` proposes the rows),
 *   `reviseAdjustmentRow`, `previewCollectiveAdjustment`, `submitCollectiveAdjustment` (one Approval
 *   Case, an HR stage then a payroll approver stage; its approval applies the adjustment as one
 *   `pay_change` Movement Batch with the reason `collective_adjustment`, rebuilding later intervals,
 *   and a leaver gets a Period Impact and no Movement), `withdrawCollectiveAdjustment`; states
 *   `draft → previewed → pending → applied | withdrawn`. Reads `collectiveAdjustment`,
 *   `listCollectiveAdjustments`, `readjustmentClauses`.
 * - Lapsed clause reviews: `lapsedClauses`, `decideLapsedClause`.
 * - The readjustment Rule Parameters, the port `pay.adjustment`, the Request Type
 *   `pay.collective_adjustment`, the event `pay.collectiveAdjustment.applied.v1`, the Watched Stream
 *   `pay.collective_adjustment` and the row reviewers other areas register
 *   (`registerAdjustmentRowReviewer`: warnings only).
 *
 * Hidden: reading the clause and its companion clauses, freezing the population, whom the agreement
 * covers, which earlier increases are compensable, the staleness of a row, the batch, the rebuild of
 * later intervals and the Period Impacts of leavers.
 */
export {
  collectiveAdjustment, listCollectiveAdjustments, planCollectiveAdjustment, previewCollectiveAdjustment, readjustmentClauses, resolveCollectiveAdjustment,
  reviseAdjustmentRow, submitCollectiveAdjustment, withdrawCollectiveAdjustment,
} from './adjustments';
export type { AdjustmentCounts, AdjustmentRowView, AdjustmentSummary, AdjustmentView, PlanAdjustmentInput, ReadjustmentClauseView, ReviseRowInput } from './adjustments';
export { LAPSING_PARAMETERS, decideLapsedClause, decideLapsedRule, lapsedClauses, lapsedRuleReviews } from './lapsed';
export type { DecideLapsedClauseInput, LapsedClauseView } from './lapsed';
export { ADJUSTMENT_STATES, LAPSED_DECISIONS } from './domain/adjustment';
export type { AdjustmentState, LapsedDecision } from './domain/adjustment';
export {
  PLANNABLE_PARAMETERS, READJUSTMENT_PARAMETERS, ROW_STATES, adjustmentRowReviewers, payAdjustmentPort, readjustmentCeiling, readjustmentFixedAmount,
  readjustmentOffsetsPriorRaises, readjustmentProportionality, readjustmentRate, registerAdjustmentRowReviewer,
} from './ports';
export type {
  AdjustmentRowReviewer, ExplanationLine, PayAdjustmentPort, PlannedRow, PlanningSegment, PlanningSubject, ReadjustmentClause, ReviewedRow, RowOffset, RowSegment,
  RowState, RowWarning,
} from './ports';
export { adjustmentRequestType, registerPayAdjustments } from './registration';
export { collectiveAdjustmentApplied, collectiveAdjustmentStream } from './events';
export { ADJUSTMENT_REQUEST, collectiveAdjustmentKind, lapsedClauseKind } from './kinds';
export * as payAdjustmentsInputs from './inputs';
