/**
 * Tables of operation group `absences` of the `time-off` area, in the `huvela` schema (ADR 0013),
 * prefixed `time_off_` (ADR 0030, ADR 0032). Re-exported by the area's `schema.ts`.
 *
 * - `time_off_absence`: one occurrence of being away of one Employment Relationship, with its state
 *   and origin. The type and its category are `health_occupational` (a sickness says someone is
 *   sick); `shown_type_code` and `shown_category` repeat them, as `time`, only when the type's
 *   manager visibility is `category`, so a reader with `time` alone sees the type exactly when the
 *   type allows it. Dates are `time`. A free-text note may say anything and is
 *   `health_occupational`. The Occurrence Reference and the day an occupational nexus was
 *   recognised say the absence is work-related: `health_occupational`.
 * - `time_off_absence_segment`: immutable. One stretch with one treatment, the quantity counted in
 *   the type's unit and the pinned treatment. A change never edits a segment: a new row
 *   `supersedes` the old one (with `removed` when the stretch is gone), so what was believed stays.
 * - `time_off_absence_state`: the Absence Timeline (ADR 0030), subject the relationship: on every
 *   date `present`, `away` (with the segment) or `partly_away` (with a revision for that date).
 *   Kept in step by the group's writer; other areas read and pin it.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, localTimeColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import { timelineTable } from '../../../kernel/timeline';
import { ABSENCE_CATEGORIES, ABSENCE_UNITS, TYPE_SOURCES } from '../types/ports';
import type { Treatment } from './ports';

/** `reported` waits for HR (a manager's report, a worker's notice); `dismissed` was a report HR found wrong. */
export const ABSENCE_STATES = ['reported', 'confirmed', 'cancelled', 'dismissed'] as const;
export type AbsenceState = (typeof ABSENCE_STATES)[number];

/** Where an absence came from. */
export const ABSENCE_ORIGINS = ['hr', 'manager_report', 'notice', 'request', 'collective', 'compensatory', 'gap', 'import'] as const;
export type AbsenceOrigin = (typeof ABSENCE_ORIGINS)[number];

/**
 * What an Occurrence Reference points at: a Safety Occurrence or an
 * Accident Report of the `safety` area. Opaque: no foreign key, never resolved by time off.
 */
export const OCCURRENCE_REF_KINDS = ['occurrence', 'accident_report'] as const;
export type OccurrenceRefKind = (typeof OCCURRENCE_REF_KINDS)[number];

/** An Occurrence Reference as commands take it and reads return it. */
export interface OccurrenceRef {
  readonly kind: OccurrenceRefKind;
  readonly id: Id;
}

/** How much of a day a segment covers: the whole day, a half of the scheduled work, or an interval. */
export const DAY_PARTS = ['full', 'first_half', 'second_half', 'interval'] as const;
export type DayPart = (typeof DAY_PARTS)[number];

export const SEGMENT_STATUSES = ['provisional', 'final'] as const;

/** The value of the Absence Timeline on a date. */
export const ABSENCE_STATE_VALUES = ['present', 'away', 'partly_away'] as const;
export type AbsenceStateValue = (typeof ABSENCE_STATE_VALUES)[number];

/** How a stored quantity was counted, for the explanation. A JSON value. */
export type QuantityBasis = {
  /** `counted` from the calendar or the interval; `assumed` from the calendar fallback or a nominal day; `open` while the end is open. */
  readonly method: 'counted' | 'assumed' | 'open';
  /** The days counted (or skipped) and why, briefly. */
  readonly days: number;
  readonly skipped: number;
  /** The calendar dataset versions read, when the unit needed them. */
  readonly calendarVersions: readonly string[];
};

export const timeOffAbsence = tenantTable('time_off_absence', {
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  typeCode: classified(text('type_code').notNull(), 'health_occupational'),
  typeSource: enumColumn('type_source', TYPE_SOURCES).notNull(),
  /** The pack that served the type when it was recorded. */
  typePack: text('type_pack'),
  category: classified(enumColumn('category', ABSENCE_CATEGORIES).notNull(), 'health_occupational'),
  /** The type code again when its visibility is `category`; `null` when dates only. */
  shownTypeCode: classified(text('shown_type_code'), 'time'),
  shownCategory: classified(enumColumn('shown_category', ABSENCE_CATEGORIES), 'time'),
  unit: enumColumn('unit', ABSENCE_UNITS).notNull(),
  state: enumColumn('state', ABSENCE_STATES).notNull(),
  origin: enumColumn('origin', ABSENCE_ORIGINS).notNull(),
  /** The record the origin names (a request, a collective absence, a gap). */
  originRef: idColumn('origin_ref'),
  startsOn: classified(localDateColumn('starts_on').notNull(), 'time'),
  /** Last day, inclusive; `null` while the end is open. */
  endsOn: classified(localDateColumn('ends_on'), 'time'),
  /** A partial day: the day part, and the interval for `interval`. */
  dayPart: enumColumn('day_part', DAY_PARTS).notNull(),
  startTime: classified(localTimeColumn('start_time'), 'time'),
  endTime: classified(localTimeColumn('end_time'), 'time'),
  expectedEnd: classified(localDateColumn('expected_end'), 'time'),
  expectedEndEstimated: boolean('expected_end_estimated').notNull().default(false),
  actualReturnOn: classified(localDateColumn('actual_return_on'), 'time'),
  /** The absence that interrupted this one, and why. */
  interruptedBy: idColumn('interrupted_by'),
  interruptedOn: classified(localDateColumn('interrupted_on'), 'time'),
  interruptionCause: classified(text('interruption_cause'), 'health_occupational'),
  /**
   * Kept as a record only (`evidence_only`): the pack said the running absence continues, so
   * this one has segments for its own reading but none of them is projected on the Timeline.
   */
  evidenceOnly: boolean('evidence_only').notNull().default(false),
  /** Employer-paid days an earlier, linked spell already used: the pack starts its count after them. */
  employerPaidDaysUsed: integer('employer_paid_days_used').notNull().default(0),
  /** The absence recorded for the same cause on the Person's other relationship. */
  linkedAbsenceId: idColumn('linked_absence_id'),
  /**
   * The Occurrence Reference: the Safety Occurrence or Accident Report this absence follows, stored
   * as given and never resolved. It tells that the absence is work-related, hence the class. Both
   * set or both `null`.
   */
  occurrenceRefKind: classified(enumColumn('occurrence_ref_kind', OCCURRENCE_REF_KINDS), 'health_occupational'),
  occurrenceRefId: classified(idColumn('occurrence_ref_id'), 'health_occupational'),
  /** The day an occupational nexus was recognised: a sickness corrected to a work accident. */
  nexusRecognisedOn: classified(localDateColumn('nexus_recognised_on'), 'health_occupational'),
  /** The pack's choices (Brazilian vacation: days sold, the 13th-advance election), typed by the pack. */
  packData: classified(jsonb('pack_data').$type<Readonly<Record<string, unknown>>>().notNull(), 'time'),
  note: classified(text('note'), 'health_occupational'),
  cancelReason: classified(text('cancel_reason'), 'health_occupational'),
  recordedAt: instantColumn('recorded_at').notNull(),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
  version: integer('version').notNull().default(1),
}, table => [
  check('time_off_absence_end_check', sql`${sql.identifier('ends_on')} is null or ${sql.identifier('ends_on')} >= ${sql.identifier('starts_on')}`),
  index('time_off_absence_relationship_idx').on(table.organizationId, table.relationshipId, table.startsOn),
  index('time_off_absence_entity_idx').on(table.organizationId, table.legalEntityId, table.startsOn),
]);

export const timeOffAbsenceSegment = tenantTable('time_off_absence_segment', {
  absenceId: idColumn('absence_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  /** Order within the absence, from 1, in date order. */
  sequence: integer('sequence').notNull(),
  startsOn: classified(localDateColumn('starts_on').notNull(), 'time'),
  /** Last day, inclusive; `null` for an open end. */
  endsOn: classified(localDateColumn('ends_on'), 'time'),
  dayPart: enumColumn('day_part', DAY_PARTS).notNull(),
  startTime: classified(localTimeColumn('start_time'), 'time'),
  endTime: classified(localTimeColumn('end_time'), 'time'),
  /** Exact decimal as text, in `unit`; `null` while the end is open. */
  quantity: classified(text('quantity'), 'time'),
  unit: enumColumn('unit', ABSENCE_UNITS).notNull(),
  quantityBasis: jsonb('quantity_basis').$type<QuantityBasis>().notNull(),
  kind: text('kind').notNull(),
  /** The pinned treatment; the payer tells a medical leave, hence the class. */
  treatment: classified(jsonb('treatment').$type<Treatment>().notNull(), 'health_occupational'),
  status: enumColumn('status', SEGMENT_STATUSES).notNull(),
  /** The segment this row replaces; the replaced one is no longer believed. */
  supersedes: idColumn('supersedes'),
  /** This row only says that the stretch it supersedes is gone. */
  removed: boolean('removed').notNull().default(false),
  reason: classified(text('reason'), 'health_occupational'),
  recordedAt: instantColumn('recorded_at').notNull(),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
}, (table, { reference }) => [
  reference(table.absenceId, timeOffAbsence),
  index('time_off_absence_segment_absence_idx').on(table.organizationId, table.absenceId, table.sequence),
  index('time_off_absence_segment_relationship_idx').on(table.organizationId, table.relationshipId, table.startsOn),
]);

export const timeOffAbsenceState = timelineTable('time_off_absence_state', {
  state: classified(enumColumn('state', ABSENCE_STATE_VALUES).notNull(), 'time'),
  absenceId: idColumn('absence_id'),
  segmentId: idColumn('segment_id'),
  /** For `partly_away`: raised every time the partial segments of the date change, so a pin sees it. */
  partialRevision: integer('partial_revision'),
});

/** what the reaction to a termination did, for the restoration worklist (`./termination/schema.ts`). */
export * from './termination/schema';
