/**
 * Tables of operation group `requests` of the `time-off` area, in the `huvela` schema (ADR 0013),
 * prefixed `time_off_`. Re-exported by the area's `schema.ts`.
 *
 * - `time_off_request`: the ask and its Approval Case (ADR 0030): its number, the relationship and
 *   the Absence Type, the kind (`request`, `notice`, `amendment`, `cancellation`; `proposal` is
 *   declared and never written), the state and, once approved, its fulfilment, the revision the
 *   case decides, who asked (`self`, `manager`, `hr`) and for whom, the computed quantity with
 *   whether the work pattern was assumed, the pack's choices, and the Absences and segments the
 *   approval wrote. The type is `health_occupational`, as on an Absence (a notice of sickness says someone is sick);
 *   `shown_type_code` repeats it, as `time`, only when the type's manager visibility is
 *   `category`, so a reader with `time` alone (a manager, an HR Grant without health) sees the type
 *   exactly when the type allows it.
 * - `time_off_request_period`: its periods, whole local dates or one date's part, each with its
 *   counted quantity.
 *
 * Reservations are the entitlements group's (`time_off_lot_reservation`); the Approval Case is the
 * approvals kernel's; the Absence Type and the Absences are the core groups': their ids are kept
 * with no foreign key and checked through those modules.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, localTimeColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import type { Quantity } from '../entitlements/domain/quantity';
import { DAY_PARTS, UNITS } from '../entitlements/domain/units';
import { FULFILMENTS, REQUESTERS, REQUEST_KINDS, REQUEST_STATES } from './domain/lifecycle';

const column = (name: string) => sql.identifier(name);

export const timeOffReachSetting = tenantTable('time_off_reach_setting', {
  workerDays: integer('worker_days').notNull(),
  managerDays: integer('manager_days').notNull(),
  version: integer('version').notNull(),
}, table => [unique('time_off_reach_setting_organization_unique').on(table.organizationId)]);

export const timeOffRequest = tenantTable('time_off_request', {
  /** From the `time-off.request` series: `2026/00042`. */
  number: text('number').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  absenceTypeCode: classified(text('absence_type_code').notNull(), 'health_occupational'),
  ...classified({
    /** The type again when its visibility is `category`; `null` when dates only. */
    shownTypeCode: text('shown_type_code'),
    kind: enumColumn('kind', REQUEST_KINDS).notNull(),
    state: enumColumn('state', REQUEST_STATES).notNull(),
    fulfilment: enumColumn('fulfilment', FULFILMENTS),
    /** The total counted in the type's unit, exact. */
    quantity: text('quantity').$type<Quantity>().notNull(),
    unit: enumColumn('unit', UNITS).notNull(),
    /** Some date was counted with the calendar fallback, not a work pattern. */
    quantityAssumed: boolean('quantity_assumed').notNull().default(false),
    /** The worker's own words; never a diagnosis (the form says so). */
    note: text('note'),
    packData: jsonb('pack_data').$type<Readonly<Record<string, unknown>>>().notNull().default({}),
    absenceIds: jsonb('absence_ids').$type<readonly Id[]>().notNull().default([]),
    segmentIds: jsonb('segment_ids').$type<readonly Id[]>().notNull().default([]),
    submittedAt: instantColumn('submitted_at'),
    resolvedAt: instantColumn('resolved_at'),
    endReason: text('end_reason'),
  }, 'time'),
  originalRequestId: idColumn('original_request_id'),
  revision: integer('revision').notNull().default(0),
  requestedBy: enumColumn('requested_by', REQUESTERS).notNull(),
  /** The Person who asked for someone else (a manager or HR); `null` when the worker asked. */
  ...classified({
    requesterPersonId: idColumn('requester_person_id'),
    requesterUserId: text('requester_user_id'),
  }, 'directory'),
  approvalCaseId: idColumn('approval_case_id'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('time_off_request_number_unique').on(table.organizationId, table.number),
  index('time_off_request_relationship_idx').on(table.organizationId, table.relationshipId, table.state),
  index('time_off_request_entity_idx').on(table.organizationId, table.legalEntityId, table.state),
]);

export const timeOffRequestPeriod = tenantTable('time_off_request_period', {
  requestId: idColumn('request_id').notNull(),
  sequence: integer('sequence').notNull(),
  ...classified({
    startsOn: localDateColumn('starts_on').notNull(),
    endsOn: localDateColumn('ends_on').notNull(),
    dayPart: enumColumn('day_part', DAY_PARTS).notNull(),
    startTime: localTimeColumn('start_time'),
    endTime: localTimeColumn('end_time'),
    quantity: text('quantity').$type<Quantity>().notNull(),
  }, 'time'),
}, (table, { reference }) => [
  reference(table.requestId, timeOffRequest, { onDelete: 'cascade' }),
  unique('time_off_request_period_sequence_unique').on(table.organizationId, table.requestId, table.sequence),
  check('time_off_request_period_dates_check', sql`${column('ends_on')} >= ${column('starts_on')}`),
  index('time_off_request_period_dates_idx').on(table.organizationId, table.startsOn, table.endsOn),
]);
