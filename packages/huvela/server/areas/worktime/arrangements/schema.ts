/**
 * Tables of operation group `arrangements` of the `worktime` area, in the `huvela` schema (ADR 0013),
 * prefixed `worktime_`. Re-exported by the area's `schema.ts`.
 *
 * - `worktime_shift_template` and its immutable versions (`worktime_shift_template_version`): the
 *   segments in local wall time, the attribution rule, the punch window and the holiday treatment.
 * - `worktime_schedule` and its immutable versions (`worktime_schedule_version`): one of four kinds,
 *   with a cycle of template versions or rest days, or flexible targets. A version is what an
 *   Arrangement pins, so editing a schedule never changes the past.
 * - `worktime_crew`: a named group at one Establishment with a cycle anchor date.
 * - `worktime_arrangement`: the Working-time Arrangement, a Timeline of the Employment Relationship
 *   written only by Movements (and Import Runs) through the `worktime.arrangement` fact group;
 *   class `employment`.
 *
 * The relationship, the Movement, the Establishment and the Hour Bank Plan version are other
 * modules' (or another group's) records, checked through their entry points; they carry no foreign
 * key here.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable, timeZoneColumn } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import { timelineTable } from '../../../kernel/timeline';
import { CONTROL_MODES } from './domain/expected';
import { SCHEDULE_KINDS, type ScheduleContent, type ShiftTemplateContent } from './domain/schedules';

/** How a Control Mode, a regime or an hour-bank enrolment is grounded. */
export const BASIS_KINDS = ['acceptance', 'document', 'agreement_clause'] as const;
export type BasisKind = (typeof BASIS_KINDS)[number];

/** A basis: the record it points at, and the pack's reason code (art. 62 I, art. 74 §4...). */
export interface Basis {
  readonly kind: BasisKind;
  /** The Acceptance, the Document or the Collective Agreement clause. */
  readonly ref: Id;
  readonly reasonCode: string | null;
  readonly note: string | null;
}

export const worktimeShiftTemplate = tenantTable('worktime_shift_template', {
  code: text('code').notNull(),
  name: text('name').notNull(),
  /** The version offered for new schedules; older versions stay pinned where used. */
  currentVersionId: idColumn('current_version_id'),
  active: boolean('active').notNull().default(true),
  version: integer('version').notNull().default(1),
}, table => [
  unique('worktime_shift_template_code_unique').on(table.organizationId, table.code),
]);

export const worktimeShiftTemplateVersion = tenantTable('worktime_shift_template_version', {
  templateId: idColumn('template_id').notNull(),
  number: integer('number').notNull(),
  content: jsonb('content').$type<ShiftTemplateContent>().notNull(),
  /** The contractual seconds of the template, kept for lists and validation. */
  contractualSeconds: integer('contractual_seconds').notNull(),
}, (table, { reference }) => [
  reference(table.templateId, worktimeShiftTemplate),
  unique('worktime_shift_template_version_number_unique').on(table.organizationId, table.templateId, table.number),
]);

export const worktimeSchedule = tenantTable('worktime_schedule', {
  code: text('code').notNull(),
  name: text('name').notNull(),
  kind: enumColumn('kind', SCHEDULE_KINDS).notNull(),
  /** Usable only by relationships of this Legal Entity; null: by any. */
  legalEntityId: idColumn('legal_entity_id'),
  currentVersionId: idColumn('current_version_id'),
  active: boolean('active').notNull().default(true),
  /** Set on the standard schedule a hire falls back to (`standard`); null for every other schedule. */
  builtin: text('builtin'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('worktime_schedule_code_unique').on(table.organizationId, table.code),
  unique('worktime_schedule_builtin_unique').on(table.organizationId, table.builtin),
]);

export const worktimeScheduleVersion = tenantTable('worktime_schedule_version', {
  scheduleId: idColumn('schedule_id').notNull(),
  number: integer('number').notNull(),
  content: jsonb('content').$type<ScheduleContent>().notNull(),
  /** The average seconds per week the version asks for; null for rostered and as-worked schedules. */
  weeklySeconds: integer('weekly_seconds'),
}, (table, { reference }) => [
  reference(table.scheduleId, worktimeSchedule),
  unique('worktime_schedule_version_number_unique').on(table.organizationId, table.scheduleId, table.number),
]);

export const worktimeCrew = tenantTable('worktime_crew', {
  establishmentId: idColumn('establishment_id').notNull(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  /** Day 0 of the rotation of every member's cycle. */
  anchorDate: localDateColumn('anchor_date').notNull(),
  activeFrom: localDateColumn('active_from').notNull(),
  /** First day the Crew is no longer active; null while it is. */
  activeUntil: localDateColumn('active_until'),
  /** Members may see their own Crew's published roster. */
  rosterVisible: boolean('roster_visible').notNull().default(true),
  version: integer('version').notNull().default(1),
}, table => [
  unique('worktime_crew_code_unique').on(table.organizationId, table.code),
  check('worktime_crew_dates_check', sql`"active_until" is null or "active_until" > "active_from"`),
  index('worktime_crew_establishment_idx').on(table.organizationId, table.establishmentId),
]);

export const worktimeArrangement = timelineTable('worktime_arrangement', {
  ...classified({
    scheduleVersionId: idColumn('schedule_version_id').notNull(),
    crewId: idColumn('crew_id'),
    anchorDate: localDateColumn('anchor_date'),
    controlMode: enumColumn('control_mode', CONTROL_MODES).notNull(),
    controlBasis: jsonb('control_basis').$type<Basis>(),
    regimeBasis: jsonb('regime_basis').$type<Basis>(),
    /** A version of an Hour Bank Plan (the `bank` group); null: not enrolled. */
    hourBankPlanVersionId: idColumn('hour_bank_plan_version_id'),
    hourBankBasis: jsonb('hour_bank_basis').$type<Basis>(),
    /** A remote worker outside the Establishment's zone; null: the employment context's zone. */
    timeZone: timeZoneColumn('time_zone'),
  }, 'employment'),
}, (table, { reference }) => [
  reference(table.scheduleVersionId, worktimeScheduleVersion),
  reference(table.crewId, worktimeCrew),
  index('worktime_arrangement_schedule_idx').on(table.organizationId, table.scheduleVersionId),
  index('worktime_arrangement_crew_idx').on(table.organizationId, table.crewId),
]);
