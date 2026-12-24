/**
 * Operation group `movements/batches` of the `people` area, server side: Movement Batches (ADR 0015
 * item 5), re-exported by the area's entry point.
 *
 * - Commands: `proposeBatch` (a type, an effective date, a reason, and a filter with common values
 *   or rows with their own values; membership frozen; returns the preview), `submitBatch` (every row
 *   revalidated, one Approval Case over every member, split when no route covers them all),
 *   `removeBatchRows` (decisions kept), `addBatchRows` (a new approval round), `withdrawBatch`.
 *   Applying is the effect of the Approval Case (`resolveBatch`), all or none.
 * - Reads: `batchDetail` (the preview: rows with before and after per fact group, findings and pack
 *   warnings, stale rows, the access diff, retroactivity, the approvers) and `listBatches`.
 * - The changes sheet (`people.movement-changes`, `changes` runs of the `import` kernel): a run drafts
 *   one batch and writes nothing else.
 * - For the Reorganization group: `insertBatch`, `applyBatch` (with `strict`), `findBatch`,
 *   `movementsOfBatch`; the pure access diff (`accessDiff`) and the unit readings it needs.
 * - For a batch another area decided (`pay`'s Collective Adjustment, ADR 0170): `applyDecidedBatch`
 *   drafts and applies it in one step, all or none, inside the caller's command.
 * - Event `people.batch.applied.v1`.
 *
 * Hidden: freezing membership; building Movements from common values or rows; the split; the
 * all-or-none application; the staleness check.
 */
export {
  BATCH_CAPABILITY, MAX_BATCH_SIZE, addBatchRows, applyDecidedBatch, batchDetail, listBatches, proposeBatch, removeBatchRows, submitBatch, withdrawBatch,
} from './batches';
export type {
  BatchGroupChange, BatchRowInput, BatchRowView, BatchSummary, BatchView, DecidedBatchInput, DecidedBatchResult, ProposeBatchInput, ProposeResult, SubmitResult,
} from './batches';
export { BATCH_MOVEMENT_TYPES, BATCH_SOURCES, BATCH_STATES } from './domain/batches';
export type { BatchMovementType, BatchSource, BatchState } from './domain/batches';
export type { AccessDiff as BatchAccessDiff, ClosingUnitGrant, GrantChange } from './domain/access-diff';
export type { BatchFilter } from './schema';
export { batchApplied } from './events';
export { BATCH_REQUEST_TYPE, movementBatchKind } from './kinds';
export { movementBatchRequest } from './request-type';
export { CHANGES_SHEET, changesSheet, stageBatchRow, unstageBatchRow } from './sheet';
export { registerMovementBatches } from './registration';
export * as batchesInputs from './inputs';
