/**
 * Operation group `movements/batches` of the `people` area, client side, re-exported by the area's
 * client entry (`app/areas/people/index.ts`). Never imports `server/`.
 *
 * - `BatchesScreen`: the body of `/huvela/people/batches` (the batches beside the chosen one's
 *   preview; "New batch" from the people list's filters and the Movement form's steps).
 * - `BatchForm`, `BatchPreview` and the composables of the routes.
 * - `BatchGrid`: the frozen membership as a grid of before and after, rows with errors pinned to
 *   the top, a `SegmentedBar` counting rows by status and `]` to the next error; its pure rules in
 *   `./grid` (`batchGrid`, `statusCounts`, `nextError`).
 * - `batchLinkFrom(query)`: the address that starts a batch from the people list's current filters
 *   ("change these people").
 */
export { default as BatchesScreen } from './BatchesScreen.vue';
export { default as BatchForm } from './BatchForm.vue';
export { default as BatchPreview } from './BatchPreview.vue';
export { default as BatchGrid } from './BatchGrid.vue';
export { useBatch, useBatches, useProposeBatch, useRemoveBatchRows, useSubmitBatch, useWithdrawBatch } from './queries';
export { BATCH_MOVEMENT_TYPES, BATCH_STATES, GROUPS_OF_TYPE, STATE_COLORS as BATCH_STATE_COLORS, batchLinkFrom, commonOf, groupOfStep, plainValue } from './types';
export type {
  AccessDiff as BatchAccessDiff, BatchFilter, BatchMovementType, BatchRowView, BatchState, BatchSummary, BatchView, ClosingUnitGrant, GrantChange,
  ProposePayload as BatchProposePayload, ProposeResult, SubmitResult,
} from './types';
