/**
 * Tables of operation group `bank` of the `worktime` area (ADR 0043), in the `huvela` schema,
 * prefixed `worktime_`.
 *
 * - `worktime_hour_bank_plan` and its immutable versions: per Legal Entity, the modality, the
 *   window, what feeds the bank, the credit factor and the limits. Enrolment is the Working-time
 *   Arrangement's `hourBankPlanVersionId` (the `arrangements` group), never a row here.
 * - The ledger, immutable: `worktime_hour_bank_lot` (a credit with the date it was earned, its
 *   expiry and the premium resolved on that date), `worktime_hour_bank_entry` (every movement, with
 *   its direction; the balance is always the sum of entries), `worktime_hour_bank_allocation` (which
 *   lot a movement consumed, first-expiring-first; a negative allocation gives seconds back to a lot
 *   when a movement is reversed). Entries are posted only when a Time Sheet closes, or by an
 *   approved manual entry.
 * - `worktime_hour_bank_reservation`: time off in lieu that holds credit until the closing posts
 *   the debit; mutable state (`active`, `released`, `consumed`).
 * - `worktime_hour_bank_manual_request`: a manual entry waiting for a second holder.
 */
import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';

const column = (name: string) => sql.identifier(name);

export const BANK_MODALITIES = ['same_period', 'individual_agreement', 'collective_agreement'] as const;
export type BankModality = (typeof BANK_MODALITIES)[number];

export const NEGATIVE_AT_TERMINATION = ['forgive', 'discount_with_basis'] as const;
export type NegativeAtTermination = (typeof NEGATIVE_AT_TERMINATION)[number];

/** The overtime kinds a plan says go to the bank or to pay. */
export const FEED_KINDS = ['overtime_band_1', 'overtime_band_2', 'overtime_rest_day', 'overtime_holiday'] as const;
export type FeedKind = (typeof FEED_KINDS)[number];
export type Feeds = Readonly<Record<FeedKind, 'bank' | 'pay'>>;

export const ENTRY_KINDS = ['credit', 'debit', 'expiry_payout', 'settlement', 'manual_entry', 'opening_balance', 'reversal'] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

export const ENTRY_DIRECTIONS = ['in', 'out'] as const;
export type EntryDirection = (typeof ENTRY_DIRECTIONS)[number];

export const LOT_SOURCES = ['time_sheet', 'opening_balance', 'manual_entry'] as const;
export type LotSource = (typeof LOT_SOURCES)[number];

export const RESERVATION_STATES = ['active', 'released', 'consumed'] as const;
export type ReservationState = (typeof RESERVATION_STATES)[number];

export const MANUAL_KINDS = ['credit', 'debit', 'opening_balance', 'reversal'] as const;
export type ManualKind = (typeof MANUAL_KINDS)[number];

export const MANUAL_STATES = ['requested', 'applied', 'rejected', 'withdrawn'] as const;
export type ManualState = (typeof MANUAL_STATES)[number];

const subject = () => ({
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
});

export const worktimeHourBankPlan = tenantTable('worktime_hour_bank_plan', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  active: boolean('active').notNull().default(true),
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('worktime_hour_bank_plan_code_unique').on(table.organizationId, table.legalEntityId, table.code),
]);

export const worktimeHourBankPlanVersion = tenantTable('worktime_hour_bank_plan_version', {
  planId: idColumn('plan_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  number: integer('number').notNull(),
  effectiveFrom: localDateColumn('effective_from').notNull(),
  modality: enumColumn('modality', BANK_MODALITIES).notNull(),
  windowMonths: integer('window_months').notNull(),
  feeds: jsonb('feeds').$type<Feeds>().notNull(),
  /** A decimal text (`"1"`, `"1.5"`): how many bank seconds one overtime second earns. */
  creditFactor: text('credit_factor').notNull(),
  dailyCreditMaxSeconds: integer('daily_credit_max_seconds'),
  balanceMaxSeconds: integer('balance_max_seconds'),
  negativeMaxSeconds: integer('negative_max_seconds').notNull().default(0),
  negativeAtTermination: enumColumn('negative_at_termination', NEGATIVE_AT_TERMINATION).notNull(),
  /** The clause or document a discount at termination rests on. */
  discountBasis: text('discount_basis'),
  expiryWarningDays: jsonb('expiry_warning_days').$type<readonly number[]>().notNull(),
  recordedAt: instantColumn('recorded_at').notNull(),
  recordedBy: text('recorded_by').notNull(),
}, (table, { reference }) => [
  reference(table.planId, worktimeHourBankPlan),
  uniqueIndex('worktime_hour_bank_plan_version_unique').on(table.organizationId, table.planId, table.number),
]);

export const worktimeHourBankLot = tenantTable('worktime_hour_bank_lot', {
  ...subject(),
  planVersionId: idColumn('plan_version_id'),
  earnedOn: classified(localDateColumn('earned_on').notNull(), 'time'),
  expiresOn: classified(localDateColumn('expires_on').notNull(), 'time'),
  workedSeconds: classified(integer('worked_seconds').notNull(), 'time'),
  creditedSeconds: classified(integer('credited_seconds').notNull(), 'time'),
  /** The overtime kind the lot came from; the premium due if it is ever paid. */
  overtimeKind: text('overtime_kind'),
  premiumRate: classified(text('premium_rate'), 'time'),
  premiumProvenance: jsonb('premium_provenance').$type<Readonly<Record<string, unknown>> | null>(),
  source: enumColumn('source', LOT_SOURCES).notNull(),
  /** The Time Sheet, opening-balance import or manual request it came from. */
  sourceId: idColumn('source_id'),
  /** The Day Result revision it was credited from. */
  sourceResultId: idColumn('source_result_id'),
  documentId: idColumn('document_id'),
  /** An opening balance whose vintages are unknown: one lot, flagged. */
  needsReview: boolean('needs_review').notNull().default(false),
}, table => [
  index('worktime_hour_bank_lot_relationship_idx').on(table.organizationId, table.relationshipId, table.expiresOn),
]);

export const worktimeHourBankEntry = tenantTable('worktime_hour_bank_entry', {
  ...subject(),
  kind: enumColumn('kind', ENTRY_KINDS).notNull(),
  direction: enumColumn('direction', ENTRY_DIRECTIONS).notNull(),
  seconds: classified(integer('seconds').notNull(), 'time'),
  postedOn: classified(localDateColumn('posted_on').notNull(), 'time'),
  /** The lot a credit or an opening balance created. */
  lotId: idColumn('lot_id'),
  /** The Time Sheet version that posted it. */
  sheetId: idColumn('sheet_id'),
  manualRequestId: idColumn('manual_request_id'),
  reversesEntryId: idColumn('reverses_entry_id'),
  /** A reference of the source (`time_off:<id>` for a consumed reservation). */
  sourceRef: text('source_ref'),
  note: classified(text('note'), 'time'),
  postedAt: instantColumn('posted_at').notNull(),
  postedBy: text('posted_by').notNull(),
}, (table, { reference }) => [
  reference(table.lotId, worktimeHourBankLot),
  index('worktime_hour_bank_entry_relationship_idx').on(table.organizationId, table.relationshipId, table.postedOn),
  index('worktime_hour_bank_entry_sheet_idx').on(table.organizationId, table.sheetId),
]);

export const worktimeHourBankAllocation = tenantTable('worktime_hour_bank_allocation', {
  relationshipId: idColumn('relationship_id').notNull(),
  entryId: idColumn('entry_id').notNull(),
  lotId: idColumn('lot_id').notNull(),
  /** Seconds the entry took from the lot; negative when a reversal gives them back. */
  seconds: integer('seconds').notNull(),
}, (table, { reference }) => [
  reference(table.entryId, worktimeHourBankEntry),
  reference(table.lotId, worktimeHourBankLot),
  index('worktime_hour_bank_allocation_lot_idx').on(table.organizationId, table.lotId),
  index('worktime_hour_bank_allocation_relationship_idx').on(table.organizationId, table.relationshipId),
]);

export const worktimeHourBankReservation = tenantTable('worktime_hour_bank_reservation', {
  ...subject(),
  startsOn: classified(localDateColumn('starts_on').notNull(), 'time'),
  endsOn: classified(localDateColumn('ends_on').notNull(), 'time'),
  seconds: classified(integer('seconds').notNull(), 'time'),
  /** The caller's reference (`time_off:<request id>`), unique per Organization. */
  sourceRef: text('source_ref').notNull(),
  state: enumColumn('state', RESERVATION_STATES).notNull(),
  releasedAt: instantColumn('released_at'),
  consumedBySheetId: idColumn('consumed_by_sheet_id'),
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('worktime_hour_bank_reservation_source_unique').on(table.organizationId, table.sourceRef),
  index('worktime_hour_bank_reservation_relationship_idx').on(table.organizationId, table.relationshipId, table.state)
    .where(sql`${column('state')} = 'active'`),
]);

export const worktimeHourBankManualRequest = tenantTable('worktime_hour_bank_manual_request', {
  ...subject(),
  kind: enumColumn('kind', MANUAL_KINDS).notNull(),
  seconds: classified(integer('seconds').notNull(), 'time'),
  earnedOn: classified(localDateColumn('earned_on'), 'time'),
  expiresOn: classified(localDateColumn('expires_on'), 'time'),
  reversesEntryId: idColumn('reverses_entry_id'),
  /** An opening balance whose vintages are unknown. */
  vintagesUnknown: boolean('vintages_unknown').notNull().default(false),
  reason: classified(text('reason').notNull(), 'time'),
  documentId: idColumn('document_id'),
  state: enumColumn('state', MANUAL_STATES).notNull(),
  approvalCaseId: idColumn('approval_case_id'),
  requestedBy: text('requested_by').notNull(),
  requesterPersonId: idColumn('requester_person_id'),
  decidedAt: instantColumn('decided_at'),
  entryId: idColumn('entry_id'),
  version: integer('version').notNull().default(1),
}, table => [
  index('worktime_hour_bank_manual_relationship_idx').on(table.organizationId, table.relationshipId),
]);
