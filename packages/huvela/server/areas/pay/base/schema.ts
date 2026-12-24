/**
 * Tables of operation group `base` of the `pay` area, in the `huvela` schema (ADR 0013), prefixed
 * `pay_`. Re-exported by the area's `schema.ts`.
 *
 * - `pay_schedule`: a Pay Schedule of a Legal Entity (frequency, anchor, payment-date and cut-off
 *   rules, active range), one of them the Legal Entity's default. Holds no personal data.
 * - `pay_subject`: one row per Employment Relationship the area holds pay facts about, with its
 *   Person and Legal Entity, so that every read of pay goes through the access module with the
 *   relationship as subject (the relationship itself is the `people` area's record, reached
 *   through its entry point; no cross-module foreign key). Later groups (recurring elements,
 *   destinations, tax profiles) read about the same subjects.
 * - `pay_base`: the Timeline of the fact group `base_pay`: amount and currency, Pay Unit, unit
 *   description, Pay Schedule and the pack's part, Data Class `compensation`, every row with a
 *   Movement or an Import Run as origin.
 */
import { boolean, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, moneyColumns, tenantTable } from '../../../db/schema/columns';
import { timelineTable } from '../../../kernel/timeline';
import { PAYMENT_RULES, PAY_UNITS, SCHEDULE_FREQUENCIES } from './domain/base-pay';

/** The pack's part of a base pay row, keyed by pack code. */
export type BasePayPackData = Readonly<Record<string, unknown>>;

export const paySchedule = tenantTable('pay_schedule', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  name: text('name').notNull(),
  frequency: enumColumn('frequency', SCHEDULE_FREQUENCIES).notNull(),
  anchorDate: localDateColumn('anchor_date').notNull(),
  paymentRule: enumColumn('payment_rule', PAYMENT_RULES).notNull(),
  paymentOffset: integer('payment_offset').notNull().default(0),
  cutOffDays: integer('cut_off_days').notNull().default(0),
  isDefault: boolean('is_default').notNull().default(false),
  activeFrom: localDateColumn('active_from').notNull(),
  /** First day the schedule is no longer used; `null` while it is. */
  activeUntil: localDateColumn('active_until'),
  version: integer('version').notNull().default(1),
  updatedAt: instantColumn('updated_at'),
}, table => [
  unique('pay_schedule_name_unique').on(table.organizationId, table.legalEntityId, table.name),
  index('pay_schedule_legal_entity_idx').on(table.organizationId, table.legalEntityId),
]);

export const paySubject = tenantTable('pay_subject', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
}, table => [
  unique('pay_subject_relationship_unique').on(table.organizationId, table.relationshipId),
  index('pay_subject_person_idx').on(table.organizationId, table.personId),
]);

export const payBase = timelineTable('pay_base', {
  ...classified({
    ...moneyColumns('base', { scale: 4 }),
    payUnit: enumColumn('pay_unit', PAY_UNITS).notNull(),
    unitDescription: text('unit_description'),
    packData: jsonb('pack_data').$type<BasePayPackData>().notNull().default({}),
  }, 'compensation'),
  payScheduleId: idColumn('pay_schedule_id').notNull(),
}, (table, { reference }) => [
  reference(table.payScheduleId, paySchedule),
  index('pay_base_schedule_idx').on(table.organizationId, table.payScheduleId),
]);
