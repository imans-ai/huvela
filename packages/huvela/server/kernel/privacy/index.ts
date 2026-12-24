/**
 * Server entry point of the `privacy` kernel module: the Processing Registry, retention, Legal Hold
 * and disposal (ADR 0011).
 *
 * The module's only public surface (ADR 0010). Other code imports `server/kernel/privacy` and
 * nothing below it; Country Packs import `./ports.ts`.
 *
 * - **Registry.** Every module declares its personal data in its own seeded `privacy.ts`; the
 *   composition root's list is registered at boot (`registerProcessingDeclarations`, from
 *   `server/plugins/privacy.ts`). `processingRegistry(ctx, { on? })` is the record of processing
 *   operations; `setProcessingOverlay` records, per Legal Entity and activity over time, the
 *   controller, privacy officer, recipients, legal-basis notes and a longer retention period.
 *   `registryGaps` is the check CI runs: every classified column is declared.
 * - **Retention.** An owner says when a record's purpose ended (`endPurpose`) or resumed
 *   (`resumePurpose`). A record is a Person's data under one activity at one Legal Entity, or one
 *   instance of it when the owner names `instance` on the `RecordRef` (one clock per Candidacy,
 *   ADR 0072); holds, disposal batches and erase handlers carry the instance too. While
 *   retained-restricted it stays out of the owner's searches, analytics and automation
 *   (`activeOnly` in the query, `retentionStateOf`), and a read of it passes `admitRead`.
 * - **Open-tier statistics** (ADR 0162). "Out of analytics" means out of person-level use. An
 *   activity that declares `countsInOpenTierStatistics` keeps counting its records in open-tier
 *   statistics while they are retained-restricted, until disposal deletes them with the record: the
 *   owner reads them through `countedInStatistics` (many records) or `admitRead` with `aggregate`
 *   (one). `objectToStatistics` records a data subject's objection: they leave every new
 *   computation and the activity's `onObjection` handler runs.
 * - **Periods.** The due date is `max(minimum, organization ?? default ?? 0)`: the pack's legal
 *   minimum, the Organization's period (`setProcessingOverlay`, at or above the minimum) or else the
 *   pack's `defaultMonths`. `retentionPeriodOf` reads the period in force; `confirmRetention`
 *   records that someone confirmed it for an activity at a Legal Entity. Until then, disposal
 *   proposals relying on a pack default carry the validation flag.
 * - **Export.** `exportFor(ctx, { personId, reason })`: what every module holds about a Person.
 * - **Holds.** `placeHold`, `liftHold`, `listHolds`.
 * - **Item clocks**. Single records that end on their own day (a stored "first
 *   opened" date, a comment, a hidden Recognition's text) follow an item-scoped rule: a module
 *   defines a clock with `defineItemClock({ key, activity, itemKind, triggers, dispose })`, each
 *   trigger `{ field | event, afterDays }`, the earliest winning, and registers it from its
 *   composition file (`registerItemClock`). Inside its own commands it calls `trackItem` (the item,
 *   its Legal Entity, the Persons it is about, the dates of its `field` triggers),
 *   `recordItemEvent` (the day an `event` trigger's event happened, or `null` to clear it) and
 *   `stopItemClock` (it removed the item by another path); `clockedItemOf` reads where an item
 *   stands. Due items appear in disposal batches as `clockedItems`, held by Legal Holds like
 *   records (an instance hold names the item itself), and execution calls the clock's `dispose` for
 *   each one alone.
 * - **Disposal.** `proposeDisposal`, `approveDisposal`, `executeDisposal`, `disposalBatchOf`,
 *   `listDisposalBatches`; the sweep proposes on its own on the day records or items fall due.
 *
 * Hidden: the legal minimum and default period from the Country Pack (`privacy.retention-minima`),
 * which the Organization may replace by any period at or above the minimum; the due date per record (there is no single retention
 * clock); who may see a restricted record; the one privileged function the immutability triggers
 * recognise, and the hold and due-date checks it repeats at execution; the scheduler work. There is
 * no other path to delete what a declaration covers, and these tables hold no personal values.
 */
export { declarations, registerProcessingDeclarations, registryGaps } from './registry';
export type { Declaration, RegisteredDeclaration, RegistryGap } from './registry';
export { processingRegistry, setProcessingOverlay } from './overlay';
export type { OverlayInput, OverlayValue, OverlayView, ProcessingRegistryView, RegistryActivityView, RegistryEntityView } from './overlay';
export { activeOnly, admitRead, endPurpose, resumePurpose, retentionStateOf } from './retention';
export type { AdmitReadInput, RecordRef, RetentionView } from './retention';
export { countedInStatistics, objectToStatistics } from './statistics';
export type { ObjectionView } from './statistics';
export { confirmRetention, retentionPeriodOf } from './confirm';
export type { RetentionConfirmationView, RetentionPeriodView } from './confirmation';
export { exportFor } from './export';
export type { ExportedActivity, ExportedLegalEntity, PersonExport } from './export';
export { listHolds, liftHold, placeHold } from './holds';
export type { HoldInput, HoldView } from './holds';
export { approveDisposal, disposalBatchOf, executeDisposal, listDisposalBatches, proposeDisposal } from './disposal';
export type { DisposalBatchView, DisposalClockedItemView, DisposalItemView } from './disposal';
export { clockedItemOf, defineItemClock, recordItemEvent, registerItemClock, stopItemClock, trackItem } from './items';
export type { ClockedItemRef, ClockedItemView, ItemClock, ItemTrigger, TrackItemInput } from './items';
export { CLOCKED_ITEM_STATES, DISPOSAL_BATCH_STATES, DISPOSAL_OUTCOMES, RETENTION_STATES } from './schema';
export type { ClockedItemState, DisposalBatchState, DisposalOutcome, RetentionStateCode } from './schema';
export { LEGAL_BASES } from './ports';
export type { LegalBasis } from './ports';
export { registerPrivacy } from './registration';
