/**
 * Operation group `adjustments` of the `pay` area, client side (ADR 0170): the Collective
 * Adjustment screens and the lapsed clause reviews. Re-exported by the area's client entry. Never
 * imports `server/`.
 */
export {
  useAdjustmentStep, useCollectiveAdjustment, useCollectiveAdjustments, useLapsedClauses, useReadjustmentClauses,
} from './queries';
export { default as PlanAdjustmentForm } from './PlanAdjustmentForm.vue';
export { default as ReviseRowForm } from './ReviseRowForm.vue';
export { default as LapsedClauseForm } from './LapsedClauseForm.vue';
export { default as WithdrawAdjustmentForm } from './WithdrawAdjustmentForm.vue';
export {
  ADJUSTMENT_STATES, LAPSED_DECISIONS, ROW_STATES, lifecycleStages, reasonKey, rowColor, rowGroups, rowsIn, stateColor,
} from './types';
export type {
  AdjustmentDetail, AdjustmentRow, AdjustmentState, AdjustmentSummary, LapsedClause, LapsedDecision, ReadjustmentClause, RowState,
} from './types';
