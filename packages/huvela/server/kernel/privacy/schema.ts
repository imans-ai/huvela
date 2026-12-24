/**
 * Tables of the `privacy` kernel module, in the `huvela` schema (ADR 0011, ADR 0013). Re-exported by
 * `server/db/schema/index.ts`. Only this module reads or writes them. They hold ids, codes, dates
 * and the reasons people give, never a value of anyone's personal data.
 *
 * - `processing_overlay`: one row per Legal Entity and processing activity that has an overlay;
 *   `processing_overlay_version` is its Timeline: the controller, the privacy officer's contact,
 *   the recipients, notes on the legal basis and the retention period the Organization chose.
 * - `retention_state`: a record (a Person's data under one activity at one Legal Entity, or one
 *   instance of it, such as a Candidacy, when the owner names one) whose purpose ended:
 *   `retained_restricted` from then, `disposed` once its batch was executed, `active` again if its
 *   purpose resumed. A record with no row is `active`.
 * - `retention_confirmation`: that someone confirmed the retention period of an activity at a Legal
 *   Entity, and which period (ADR 0072).
 * - `statistics_objection`: that a data subject objected to an activity counting their records in
 *   open-tier statistics (ADR 0162); one row per Person and activity.
 * - `legal_hold`: an instruction that stops disposal over a scope, with its reason; lifted, never
 *   deleted.
 * - `disposal_batch` and `disposal_batch_item`: what the system proposed, who approved it, and what
 *   execution did with each record.
 * - `privacy_clocked_item`: one item under an item clock: its kind and id, the Persons it is about,
 *   the dates of its triggers and its due date; and `privacy_disposal_clocked_item`: the clocked
 *   items a disposal batch lists, with their outcomes.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../db/schema/columns';
import type { DatasetPin } from '../country';
import type { Id, SubjectKind } from '../ids';
import type { LocalDate } from '../time';
import { timelineTable } from '../timeline';

export const RETENTION_STATES = ['active', 'retained_restricted', 'disposed'] as const;
export type RetentionStateCode = (typeof RETENTION_STATES)[number];

export const DISPOSAL_BATCH_STATES = ['proposed', 'approved', 'executed'] as const;
export type DisposalBatchState = (typeof DISPOSAL_BATCH_STATES)[number];

/**
 * What execution did with one record: `disposed`; `held` (a Legal Hold placed after the proposal);
 * `deferred` (no longer due, the Organization extended its period); `no_handler` (its activity
 * lost its erase handler). Only `disposed` changes the record.
 */
export const DISPOSAL_OUTCOMES = ['pending', 'disposed', 'held', 'deferred', 'no_handler'] as const;
export type DisposalOutcome = (typeof DISPOSAL_OUTCOMES)[number];

/** A column by its SQL name in a check constraint, unqualified, as Postgres reads it back. */
const column = (name: string) => sql`${sql.identifier(name)}`;

/** An optional record instance: its subject kind and id, both or neither (ADR 0072). */
const instanceColumns = () => ({
  instanceKind: text('instance_kind').$type<SubjectKind>(),
  instanceId: idColumn('instance_id'),
});
const instancePair = (table: string) => check(`${table}_instance_check`, sql`(${column('instance_kind')} is null) = (${column('instance_id')} is null)`);

export const processingOverlay = tenantTable('processing_overlay', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The declaration's activity code (`audit.events`). */
  activity: text('activity').notNull(),
  /** Raised by every new version, for `If-Match`. */
  version: integer('version').notNull().default(1),
}, table => [
  unique('processing_overlay_activity_unique').on(table.organizationId, table.legalEntityId, table.activity),
]);

export const processingOverlayVersion = timelineTable('processing_overlay_version', {
  /** Who decides on the processing; null: the Legal Entity itself (the default controller). */
  controller: classified(text('controller'), 'directory'),
  /** How to reach the privacy officer (encarregado) for this activity. */
  privacyOfficer: classified(text('privacy_officer'), 'directory'),
  /** Who receives the data (a payroll bureau, a benefits provider), by name. */
  recipients: jsonb('recipients').$type<readonly string[]>().notNull(),
  legalBasisNotes: text('legal_basis_notes'),
  /** The retention the Organization chose, in months from the anchor; never below the legal minimum. */
  retentionMonths: integer('retention_months'),
}, (table, { reference }) => [reference(table.subjectId, processingOverlay)]);

export const retentionState = tenantTable('retention_state', {
  activity: text('activity').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  personId: idColumn('person_id').notNull(),
  ...instanceColumns(),
  state: enumColumn('state', RETENTION_STATES).notNull(),
  /** The day the record's purpose ended: its retention counts from here. */
  anchor: localDateColumn('anchor').notNull(),
  /** First day it may be disposed of, as last computed; null: retained without end. */
  dueOn: localDateColumn('due_on'),
  /** The legal minimum in months it was computed with; null: the pack lists none. */
  minimumMonths: integer('minimum_months'),
  /** The dataset the minimum came from. */
  minimumPin: jsonb('minimum_pin').$type<DatasetPin>(),
  awaitingValidation: boolean('awaiting_validation').notNull().default(false),
  restrictedAt: instantColumn('restricted_at').notNull(),
  disposedAt: instantColumn('disposed_at'),
  disposalBatchId: idColumn('disposal_batch_id'),
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('retention_state_record_unique').on(table.organizationId, table.activity, table.legalEntityId, table.personId).where(sql`${column('instance_id')} is null`),
  uniqueIndex('retention_state_instance_unique').on(table.organizationId, table.activity, table.legalEntityId, table.instanceKind, table.instanceId)
    .where(sql`${column('instance_id')} is not null`),
  instancePair('retention_state'),
  index('retention_state_person_idx').on(table.organizationId, table.personId),
  index('retention_state_due_idx').on(table.organizationId, table.state, table.dueOn),
]);

export const legalHold = tenantTable('legal_hold', {
  /** The scope: every part named must match a record; none named covers the whole Organization. */
  personId: idColumn('person_id'),
  legalEntityId: idColumn('legal_entity_id'),
  activity: text('activity'),
  ...instanceColumns(),
  reason: text('reason').notNull(),
  placedAt: instantColumn('placed_at').notNull(),
  placedBy: classified(text('placed_by').notNull(), 'directory'),
  liftedAt: instantColumn('lifted_at'),
  liftedBy: classified(text('lifted_by'), 'directory'),
  liftReason: text('lift_reason'),
  version: integer('version').notNull().default(1),
}, table => [
  index('legal_hold_person_idx').on(table.organizationId, table.personId),
  check('legal_hold_lifted_check', sql`(${column('lifted_at')} is null) = (${column('lifted_by')} is null)`),
  instancePair('legal_hold'),
]);

export const disposalBatch = tenantTable('disposal_batch', {
  state: enumColumn('state', DISPOSAL_BATCH_STATES).notNull(),
  proposedAt: instantColumn('proposed_at').notNull(),
  /** The Host User who asked for the proposal; null: the scheduled sweep. */
  proposedBy: classified(text('proposed_by'), 'directory'),
  approvedAt: instantColumn('approved_at'),
  approvedBy: classified(text('approved_by'), 'directory'),
  approvalReason: text('approval_reason'),
  executedAt: instantColumn('executed_at'),
  version: integer('version').notNull().default(1),
}, table => [
  index('disposal_batch_state_idx').on(table.organizationId, table.state),
]);

export const disposalBatchItem = tenantTable('disposal_batch_item', {
  batchId: idColumn('batch_id').notNull(),
  retentionStateId: idColumn('retention_state_id').notNull(),
  activity: text('activity').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  personId: idColumn('person_id').notNull(),
  ...instanceColumns(),
  dueOn: localDateColumn('due_on').notNull(),
  awaitingValidation: boolean('awaiting_validation').notNull(),
  outcome: enumColumn('outcome', DISPOSAL_OUTCOMES).notNull(),
}, (table, { reference }) => [
  reference(table.batchId, disposalBatch),
  reference(table.retentionStateId, retentionState),
  unique('disposal_batch_item_record_unique').on(table.organizationId, table.batchId, table.retentionStateId),
  index('disposal_batch_item_state_idx').on(table.organizationId, table.retentionStateId, table.outcome),
  instancePair('disposal_batch_item'),
]);

export const retentionConfirmation = tenantTable('retention_confirmation', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  activity: text('activity').notNull(),
  /** The period confirmed, in months from the anchor, as it stood when confirmed. */
  months: integer('months').notNull(),
  confirmedAt: instantColumn('confirmed_at').notNull(),
  confirmedBy: classified(text('confirmed_by').notNull(), 'directory'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('retention_confirmation_activity_unique').on(table.organizationId, table.legalEntityId, table.activity),
]);

export const statisticsObjection = tenantTable('statistics_objection', {
  activity: text('activity').notNull(),
  personId: idColumn('person_id').notNull(),
  objectedAt: instantColumn('objected_at').notNull(),
  /** The Host User who recorded it for the data subject. */
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('statistics_objection_person_unique').on(table.organizationId, table.activity, table.personId),
]);

export const CLOCKED_ITEM_STATES = ['counting', 'disposed', 'stopped'] as const;
/**
 * Where a clocked item stands: `counting` while its clock runs (due once a trigger has a date and
 * its days have run); `disposed` once a batch disposed of it; `stopped` when its owner removed it
 * by another path (an erasure request, its own purge).
 */
export type ClockedItemState = (typeof CLOCKED_ITEM_STATES)[number];

export const clockedItem = tenantTable('privacy_clocked_item', {
  /** The item clock's key (`intranet.first_opened`). */
  clock: text('clock').notNull(),
  /** The clock's processing activity, kept for holds and the record. */
  activity: text('activity').notNull(),
  itemKind: text('item_kind').$type<SubjectKind>().notNull(),
  itemId: idColumn('item_id').notNull(),
  /** null: the item belongs to no single Legal Entity. */
  legalEntityId: idColumn('legal_entity_id'),
  /** The Persons the item is about, for Legal Holds and merges. */
  personIds: jsonb('person_ids').$type<readonly Id[]>().notNull(),
  /** The dates known, by trigger name (`{ "expiresOn": "2026-03-31" }`). */
  dates: jsonb('dates').$type<Readonly<Record<string, LocalDate>>>().notNull(),
  /** The earliest due date of its triggers, as last computed; null while no trigger has a date. */
  dueOn: localDateColumn('due_on'),
  state: enumColumn('state', CLOCKED_ITEM_STATES).notNull(),
  disposedAt: instantColumn('disposed_at'),
  disposalBatchId: idColumn('disposal_batch_id'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('privacy_clocked_item_unique').on(table.organizationId, table.clock, table.itemKind, table.itemId),
  index('privacy_clocked_item_due_idx').on(table.organizationId, table.state, table.dueOn),
]);

/** One clocked item a disposal batch lists, and what execution did with it. */
export const disposalClockedItem = tenantTable('privacy_disposal_clocked_item', {
  batchId: idColumn('batch_id').notNull(),
  clockedItemId: idColumn('clocked_item_id').notNull(),
  clock: text('clock').notNull(),
  activity: text('activity').notNull(),
  itemKind: text('item_kind').$type<SubjectKind>().notNull(),
  itemId: idColumn('item_id').notNull(),
  legalEntityId: idColumn('legal_entity_id'),
  personIds: jsonb('person_ids').$type<readonly Id[]>().notNull(),
  dueOn: localDateColumn('due_on').notNull(),
  outcome: enumColumn('outcome', DISPOSAL_OUTCOMES).notNull(),
}, (table, { reference }) => [
  reference(table.batchId, disposalBatch),
  reference(table.clockedItemId, clockedItem),
  unique('privacy_disposal_clocked_item_unique').on(table.organizationId, table.batchId, table.clockedItemId),
  index('privacy_disposal_clocked_item_state_idx').on(table.organizationId, table.clockedItemId, table.outcome),
]);
