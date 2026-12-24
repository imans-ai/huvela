/**
 * Operation group `identity/lifecycle` of the `people` area, server side: the end of the record's
 * life (ADR 0011), re-exported by the area's entry point.
 *
 * - Merge: `mergePreview(ctx, { survivorId, absorbedId })` (only what is needed to compare, what
 *   would move, why it would be refused) and `mergePersons(ctx, { survivorId, absorbedId, reason })`
 *   with the absorbed Person's version; `mergedInto` resolves an absorbed id to its survivor. The
 *   merge runs every registration of the people port's re-pointing registry (`registerMergeRepoint`
 *   from each kernel module's and area's composition, naming the Person-id columns it `moves` and
 *   `keeps`) in one transaction, tombstones the absorbed Person (`merged_into_id`), records an
 *   immutable `people_merge` row and publishes `people.person.merged.v1` (`personMerged`). There
 *   is no unmerge.
 * - Retention: `recordStage(ctx, { personId })` says whether the record is `active`, `ended` or
 *   `restricted` today, computed from the relationships; `retainedRecord(ctx, { personId, reason })`
 *   is the one read of a restricted record, under `huvela.people.retained_read`, logged with its
 *   reason. The transitions themselves follow from the relationships group's ends, cancellations,
 *   reinstatements and confirmations, and from the due work `people.restrictAfterEnd`.
 * - A draft never submitted: `deleteDraftRelationship(ctx, { relationshipId, reason })` within 30
 *   days of its creation, when nothing references it (the one deletion outside disposal).
 * - The Access tab: `personAccess(ctx, { personId })`.
 * - The operational window is the People setting `identity-lifecycle.operational_window_days`.
 *
 * Hidden: the order of re-pointing and its single transaction, which Identifiers move, tombstones,
 * which processing activities move at which transition, reactivation on rehire, and that a
 * restricted record stays out of search, lists, worklists and the Person Record (the Person reach's
 * conditions, `ordinary-use.ts`).
 */
export { mergedInto, mergePersons, mergePreview } from './merge';
export type {
  MergeInput, MergePersonsInput, MergePreview, MergeRefusal, MergeRefusalRule, MergeRelationshipView, MergeResult, MergeSideView, SchemeComparison,
} from './merge';
export { recordStage, retainedRecord } from './retained';
export type { RecordStageView, RetainedRecordView, RetainedRelationship } from './retained';
export { deleteDraftRelationship } from './drafts';
export type { DeleteDraftInput } from './drafts';
export { personAccess } from './access-panel';
export type { AccessGrantRow, AccessManagerRow, PersonAccessView } from './access-panel';
export { operationalWindowSetting, restrictAfterEndWork } from './retention';
export { LIFECYCLE_STAGES } from './domain/stages';
export type { LifecycleStage } from './domain/stages';
export { personMerged } from './events';
export { personMergeKind } from './kinds';
export { ACCESS_TAB, registerLifecycle } from './registration';
export * as lifecycleInputs from './inputs';
