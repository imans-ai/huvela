/**
 * Tables of operation group `programming` of the `time-off` area, in the `huvela` schema (ADR
 * 0013), prefixed `time_off_`. Re-exported by the area's `schema.ts`.
 *
 * - `time_off_vacation_programming`: one placement of periods on one lot of a statutory regime,
 *   through either door: its state, the worker's legal choices copied from the proposal (days sold
 *   and the period they are paid with, the 13th advance, a student's school holidays), the pack's
 *   last review with its pins, the Approval Case of a proposal, the notice and the Acceptance of
 *   the worker's choices. The lot is the entitlements group's and the request the requests group's:
 *   their ids carry no foreign key.
 * - `time_off_vacation_period`: the periods of a programming, with the days after the concession
 *   deadline (`late_days`), the pay-by date brought forward to a banking day, and the Absence
 *   written when the programming was confirmed.
 * - `time_off_programming_exception` (immutable): every `exception` or `needs_review` a holder of
 *   `huvela.time_off.override` proceeded past: the check, the reason, the evidence, who and when.
 * - `time_off_br_thirteenth_election`: the January request of the 13th-salary advance with
 *   vacation, one per relationship and year, with the Acceptance that records it. The Brazil part
 *   of the area; read through `thirteenthAdvance` so it can move to payroll.
 * - `time_off_vacation_opening`: the opening state of a statutory regime for a relationship whose
 *   history Huvela does not hold (ADR 0018): the anchor period (sequence and start) the replay starts
 *   from, the days taken and sold in it and its unjustified absences, from an Import Run or HR.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { LocalDate } from '../../../kernel/time';
import { DOORS, ELECTION_STATES, EXCEPTION_LEVELS, PROGRAMMING_STATES } from './domain/states';
import type { ProgrammingReview, StudentFacts } from './ports';

const column = (name: string) => sql.identifier(name);

/** The pack's review as stored: the reviewed answer, the day it was made and the pack release. */
export type StoredReview = Extract<ProgrammingReview, { status: 'reviewed' }> & {
  readonly reviewedOn: LocalDate;
  readonly packRelease: string;
};

export const timeOffVacationProgramming = tenantTable('time_off_vacation_programming', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The lot drawn on (entitlements group); `null` while the opening state is unknown. */
  lotId: idColumn('lot_id'),
  regimeCode: text('regime_code').notNull(),
  lotSequence: integer('lot_sequence'),
  /** The statutory Absence Type the regime feeds (types group), by its code, as the lots keep it. */
  absenceTypeCode: text('absence_type_code').notNull(),
  door: enumColumn('door', DOORS).notNull(),
  ...classified({
    state: enumColumn('state', PROGRAMMING_STATES).notNull(),
    soldDays: integer('sold_days').notNull().default(0),
    /** The period (1-based) the days sold are paid with; the first by default. */
    soldWithPeriod: integer('sold_with_period').notNull().default(1),
    soldRequestedOn: localDateColumn('sold_requested_on'),
    thirteenthAdvance: boolean('thirteenth_advance').notNull().default(false),
    student: jsonb('student').$type<StudentFacts | null>(),
    /** The day the notice was (or will be) given. */
    noticeOn: localDateColumn('notice_on'),
    review: jsonb('review').$type<StoredReview | null>(),
    note: text('note'),
    cancelReason: text('cancel_reason'),
  }, 'time'),
  thirteenthElectionId: idColumn('thirteenth_election_id'),
  approvalCaseId: idColumn('approval_case_id'),
  /** The Time Off Request of kind `proposal` that fronts it, when the requests group made one. */
  requestId: idColumn('request_id'),
  noticeDocumentId: idColumn('notice_document_id'),
  noticeAcceptanceId: idColumn('notice_acceptance_id'),
  choicesDocumentId: idColumn('choices_document_id'),
  choicesAcceptanceId: idColumn('choices_acceptance_id'),
  /** The Host User who placed or proposed it. */
  requestedBy: classified(text('requested_by').notNull(), 'directory'),
  /** A manager proposed on the worker's behalf. */
  onBehalf: boolean('on_behalf').notNull().default(false),
  /** Raised by every change the Approval Case or the Acceptance must see again. */
  revision: integer('revision').notNull().default(1),
  confirmedAt: instantColumn('confirmed_at'),
  confirmedBy: classified(text('confirmed_by'), 'directory'),
  cancelledAt: instantColumn('cancelled_at'),
  version: integer('version').notNull().default(1),
}, table => [
  check('time_off_vacation_programming_sold_check', sql`${column('sold_days')} >= 0 and ${column('sold_with_period')} >= 1`),
  index('time_off_vacation_programming_relationship_idx').on(table.organizationId, table.relationshipId, table.state),
  index('time_off_vacation_programming_lot_idx').on(table.organizationId, table.lotId),
  index('time_off_vacation_programming_entity_idx').on(table.organizationId, table.legalEntityId, table.state),
]);

export const timeOffVacationPeriod = tenantTable('time_off_vacation_period', {
  programmingId: idColumn('programming_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  sequence: integer('sequence').notNull(),
  ...classified({
    startsOn: localDateColumn('starts_on').notNull(),
    endsOn: localDateColumn('ends_on').notNull(),
    days: integer('days').notNull(),
    lateDays: integer('late_days').notNull().default(0),
    payBy: localDateColumn('pay_by').notNull(),
  }, 'time'),
  /** The Absence written at confirmation (absences group). */
  absenceId: idColumn('absence_id'),
}, (table, { reference }) => [
  reference(table.programmingId, timeOffVacationProgramming),
  unique('time_off_vacation_period_sequence_unique').on(table.organizationId, table.programmingId, table.sequence),
  check('time_off_vacation_period_dates_check', sql`${column('ends_on')} >= ${column('starts_on')}`),
  index('time_off_vacation_period_relationship_idx').on(table.organizationId, table.relationshipId, table.startsOn),
]);

export const timeOffProgrammingException = tenantTable('time_off_programming_exception', {
  programmingId: idColumn('programming_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The programming's revision the decision was about. */
  revision: integer('revision').notNull(),
  ...classified({
    checkCode: text('check_code').notNull(),
    level: enumColumn('level', EXCEPTION_LEVELS).notNull(),
    periodIndex: integer('period_index'),
    reason: text('reason').notNull(),
  }, 'time'),
  evidenceDocumentId: idColumn('evidence_document_id'),
  acceptanceId: idColumn('acceptance_id'),
  decidedBy: classified(text('decided_by').notNull(), 'directory'),
  decidedAt: instantColumn('decided_at').notNull(),
}, (table, { reference }) => [
  reference(table.programmingId, timeOffVacationProgramming),
  index('time_off_programming_exception_programming_idx').on(table.organizationId, table.programmingId),
]);

export const timeOffBrThirteenthAdvanceElection = tenantTable('time_off_br_thirteenth_election', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  year: integer('year').notNull(),
  ...classified({
    requestedOn: localDateColumn('requested_on').notNull(),
    state: enumColumn('state', ELECTION_STATES).notNull(),
  }, 'time'),
  documentId: idColumn('document_id'),
  acceptanceId: idColumn('acceptance_id'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('time_off_br_thirteenth_election_year_unique').on(table.organizationId, table.relationshipId, table.year),
]);

export const timeOffVacationOpening = tenantTable('time_off_vacation_opening', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  regimeCode: text('regime_code').notNull(),
  ...classified({
    sequence: integer('sequence').notNull(),
    earnFrom: localDateColumn('earn_from').notNull(),
    daysTaken: integer('days_taken').notNull().default(0),
    daysSold: integer('days_sold').notNull().default(0),
    unjustifiedAbsences: integer('unjustified_absences').notNull().default(0),
  }, 'time'),
  importRunId: idColumn('import_run_id'),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('time_off_vacation_opening_sequence_unique').on(table.organizationId, table.relationshipId, table.regimeCode, table.sequence),
  check('time_off_vacation_opening_figures_check', sql`${column('days_taken')} >= 0 and ${column('days_sold')} >= 0 and ${column('unjustified_absences')} >= 0`),
]);

export * from './collective/schema';
export * from './blackouts/schema';
