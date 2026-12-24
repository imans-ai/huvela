/**
 * Tables of the hand-off part of operation group `absences`, in the `huvela` schema, prefixed
 * `time_off_`. Re-exported by the group's `schema.ts`.
 *
 * - `time_off_gap_classification`: how a specialist classified an attendance gap of time tracking
 *   (a justified Absence, an `unjustified` one, or "no absence" handed back), once per gap.
 * - `time_off_compensatory_day`: a day or part of a day off from the hour bank, created by time
 *   tracking through `recordCompensatory`, by its bank reference: the Absence it became and whether
 *   it was cancelled. One row per reference, so a retry writes nothing twice.
 * - `time_off_fact_change`: the change journal an exporting payroll reads with
 *   `factsChangedSince`: one row per absence event (added, changed, cancelled), in a stable order
 *   (`recorded_at`, then `id`), written by the area's reaction to its own absence events. References
 *   only.
 */
import { index, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../../db/schema/columns';
import type { Id } from '../../../../kernel/ids';

export const GAP_DECISIONS = ['justified', 'unjustified', 'no_absence'] as const;
export type GapDecision = (typeof GAP_DECISIONS)[number];

export const timeOffGapClassification = tenantTable('time_off_gap_classification', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** Time tracking's reference of the gap. */
  gapKey: text('gap_key').notNull(),
  gapRevision: text('gap_revision').notNull(),
  ...classified({
    date: localDateColumn('date').notNull(),
    decision: enumColumn('decision', GAP_DECISIONS).notNull(),
  }, 'time'),
  /** The Absence the classification wrote, for `justified` and `unjustified`. */
  absenceId: idColumn('absence_id'),
  /** A justified type may reveal health; the note may say anything. */
  ...classified({
    typeCode: text('type_code'),
    note: text('note'),
  }, 'health_occupational'),
  decidedAt: instantColumn('decided_at').notNull(),
  decidedBy: classified(text('decided_by').notNull(), 'directory'),
}, table => [
  unique('time_off_gap_classification_gap_unique').on(table.organizationId, table.gapKey),
  index('time_off_gap_classification_relationship_idx').on(table.organizationId, table.relationshipId, table.date),
]);

export const timeOffCompensatoryDay = tenantTable('time_off_compensatory_day', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** Time tracking's reference of the reservation on the hour bank. */
  bankRef: text('bank_ref').notNull(),
  absenceIds: jsonb('absence_ids').$type<readonly Id[]>().notNull().default([]),
  cancelledAt: instantColumn('cancelled_at'),
}, table => [
  unique('time_off_compensatory_day_ref_unique').on(table.organizationId, table.bankRef),
  index('time_off_compensatory_day_relationship_idx').on(table.organizationId, table.relationshipId),
]);

export const FACT_KINDS = ['absence'] as const;
export const FACT_CHANGES = ['added', 'changed', 'cancelled'] as const;
export type FactChange = (typeof FACT_CHANGES)[number];

export const timeOffFactChange = tenantTable('time_off_fact_change', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  factKind: enumColumn('fact_kind', FACT_KINDS).notNull(),
  factId: idColumn('fact_id').notNull(),
  change: enumColumn('change', FACT_CHANGES).notNull(),
  /** The dates the change touched, `to` excluded; `null` runs on. */
  touchedFrom: localDateColumn('touched_from').notNull(),
  touchedTo: localDateColumn('touched_to'),
  /** The outbox event it was written from: a replay writes nothing. */
  eventId: idColumn('event_id').notNull(),
  recordedAt: instantColumn('recorded_at').notNull(),
}, table => [
  unique('time_off_fact_change_event_unique').on(table.organizationId, table.eventId),
  index('time_off_fact_change_cursor_idx').on(table.organizationId, table.legalEntityId, table.recordedAt, table.id),
]);

export type GapClassificationRow = typeof timeOffGapClassification.$inferSelect;
export type CompensatoryDayRow = typeof timeOffCompensatoryDay.$inferSelect;
export type FactChangeRow = typeof timeOffFactChange.$inferSelect;
