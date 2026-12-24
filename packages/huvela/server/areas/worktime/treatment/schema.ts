/**
 * Tables of operation group `treatment` of the `worktime` area (ADR 0041), in the `huvela` schema
 * (ADR 0013), prefixed `worktime_`.
 *
 * - `worktime_treatment_request`: one relationship and one Operational Day, with typed operations
 *   and Justifications. States `draft → requested → approved → applied`, with `rejected`,
 *   `withdrawn`, `needs_revision` and `superseded`. Applying writes nothing to the Recorder
 *   Journal: the operations become effective treatment rows the calculation reads.
 * - `worktime_treatment_operation`: `include` (a mark that was not recorded, with its instant and
 *   zone), `disregard` (an original punch kept and excluded), `pair` (a direction or Operational-Day
 *   hint, never a new instant). Immutable once applied (migration trigger).
 * - `worktime_justification`: a deviation with a reason from the Catalog
 *   `worktime.justification_reason`, evidence Documents and a disposition.
 * - `worktime_declared_time`: an approved interval of work without punches.
 * - `worktime_contest`: the worker's objection to a treatment, a day or a statement.
 *
 * Every row carries the Person, relationship and Legal Entity as its access subject; the content is
 * the `time` Data Class (a medical document is never stored here: time off owns it).
 */
import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, text } from 'drizzle-orm/pg-core';
import {
  classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable, timeZoneColumn,
} from '../../../db/schema/columns';

export const TREATMENT_STATES = ['draft', 'requested', 'approved', 'applied', 'rejected', 'withdrawn', 'needs_revision', 'superseded'] as const;
export type TreatmentState = (typeof TREATMENT_STATES)[number];

/** Who started a request: the worker, their manager, or a holder of `huvela.time.treat`. */
export const TREATMENT_ORIGINS = ['worker', 'manager', 'hr'] as const;
export type TreatmentOrigin = (typeof TREATMENT_ORIGINS)[number];

export const OPERATION_KINDS = ['include', 'disregard', 'pair'] as const;
export type OperationKind = (typeof OPERATION_KINDS)[number];

export const MARK_DIRECTIONS = ['in', 'out'] as const;
export type MarkDirection = (typeof MARK_DIRECTIONS)[number];

export const DEVIATIONS = ['late', 'early_leave', 'missing_hours', 'unplanned_work', 'short_break'] as const;
export type Deviation = (typeof DEVIATIONS)[number];

export const DISPOSITIONS = ['excused_paid', 'excused_unpaid', 'compensate_from_bank', 'none'] as const;
export type Disposition = (typeof DISPOSITIONS)[number];

export const DECLARED_STATES = ['requested', 'applied', 'rejected', 'withdrawn'] as const;
export type DeclaredState = (typeof DECLARED_STATES)[number];

export const CONTEST_TARGETS = ['treatment', 'day', 'statement'] as const;
export type ContestTarget = (typeof CONTEST_TARGETS)[number];

export const CONTEST_STATES = ['open', 'upheld', 'partly_upheld', 'dismissed', 'withdrawn'] as const;
export type ContestState = (typeof CONTEST_STATES)[number];

/** The access subject every treatment row carries. */
const subject = () => ({
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
});

export const worktimeTreatmentRequest = tenantTable('worktime_treatment_request', {
  ...subject(),
  operationalDay: classified(localDateColumn('operational_day').notNull(), 'time'),
  state: enumColumn('state', TREATMENT_STATES).notNull(),
  origin: enumColumn('origin', TREATMENT_ORIGINS).notNull(),
  /** The Host user who made it, and their Person when linked. */
  requestedBy: text('requested_by').notNull(),
  requesterPersonId: idColumn('requester_person_id'),
  requestedAt: instantColumn('requested_at'),
  /** Why (mandatory for HR's direct inclusions and for every `disregard`). */
  reason: classified(text('reason'), 'time'),
  approvalCaseId: idColumn('approval_case_id'),
  /** The hash of the day's inputs (marks and earlier treatments) the request was made against. */
  basisFingerprint: text('basis_fingerprint').notNull(),
  /** A `disregard` by HR waits for a second holder of `huvela.time.treat`. */
  needsSecondHolder: boolean('needs_second_holder').notNull().default(false),
  decidedAt: instantColumn('decided_at'),
  decisionComment: classified(text('decision_comment'), 'time'),
  appliedAt: instantColumn('applied_at'),
  appliedBy: text('applied_by'),
  supersededBy: idColumn('superseded_by'),
  version: integer('version').notNull().default(1),
}, table => [
  index('worktime_treatment_request_day_idx').on(table.organizationId, table.relationshipId, table.operationalDay),
  index('worktime_treatment_request_state_idx').on(table.organizationId, table.state),
]);

export const worktimeTreatmentOperation = tenantTable('worktime_treatment_operation', {
  requestId: idColumn('request_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  operationalDay: classified(localDateColumn('operational_day').notNull(), 'time'),
  position: integer('position').notNull(),
  kind: enumColumn('kind', OPERATION_KINDS).notNull(),
  /** The original punch a `disregard` or a `pair` is about. */
  targetJournalId: idColumn('target_journal_id'),
  /** The included mark's instant and legal zone. */
  instant: classified(instantColumn('instant'), 'time'),
  timeZone: timeZoneColumn('time_zone'),
  /** A direction hint (`include`, `pair`). */
  direction: classified(enumColumn('direction', MARK_DIRECTIONS), 'time'),
  /** A `pair` hint: the Operational Day the mark belongs to. */
  pairDay: classified(localDateColumn('pair_day'), 'time'),
  /** A code of the Catalog `worktime.justification_reason`. */
  reasonCode: text('reason_code'),
  note: classified(text('note'), 'time'),
  /** Set when the request is applied; the row is immutable from then on. */
  appliedAt: instantColumn('applied_at'),
}, (table, { reference }) => [
  reference(table.requestId, worktimeTreatmentRequest),
  index('worktime_treatment_operation_request_idx').on(table.organizationId, table.requestId),
  index('worktime_treatment_operation_day_idx').on(table.organizationId, table.relationshipId, table.operationalDay),
]);

export const worktimeJustification = tenantTable('worktime_justification', {
  ...subject(),
  /** The request it belongs to; `null` for a bulk Justification HR applied directly. */
  requestId: idColumn('request_id'),
  batchId: idColumn('batch_id'),
  operationalDay: classified(localDateColumn('operational_day').notNull(), 'time'),
  deviation: classified(enumColumn('deviation', DEVIATIONS).notNull(), 'time'),
  reasonCode: text('reason_code').notNull(),
  disposition: classified(enumColumn('disposition', DISPOSITIONS).notNull(), 'time'),
  /** How much of the deviation it covers, in seconds; `null` for all of it. */
  seconds: integer('seconds'),
  evidenceDocumentIds: jsonb('evidence_document_ids').$type<readonly string[]>().notNull().default(sql`'[]'::jsonb`),
  note: classified(text('note'), 'time'),
  appliedAt: instantColumn('applied_at'),
  createdBy: text('created_by').notNull(),
}, table => [
  index('worktime_justification_day_idx').on(table.organizationId, table.relationshipId, table.operationalDay),
  index('worktime_justification_request_idx').on(table.organizationId, table.requestId),
]);

export const worktimeDeclaredTime = tenantTable('worktime_declared_time', {
  ...subject(),
  operationalDay: classified(localDateColumn('operational_day').notNull(), 'time'),
  startsAt: classified(instantColumn('starts_at').notNull(), 'time'),
  endsAt: classified(instantColumn('ends_at').notNull(), 'time'),
  timeZone: timeZoneColumn('time_zone').notNull(),
  reasonCode: text('reason_code').notNull(),
  note: classified(text('note'), 'time'),
  evidenceDocumentIds: jsonb('evidence_document_ids').$type<readonly string[]>().notNull().default(sql`'[]'::jsonb`),
  state: enumColumn('state', DECLARED_STATES).notNull(),
  origin: enumColumn('origin', TREATMENT_ORIGINS).notNull(),
  requestedBy: text('requested_by').notNull(),
  requesterPersonId: idColumn('requester_person_id'),
  approvalCaseId: idColumn('approval_case_id'),
  decisionComment: classified(text('decision_comment'), 'time'),
  decidedAt: instantColumn('decided_at'),
  appliedAt: instantColumn('applied_at'),
  version: integer('version').notNull().default(1),
}, table => [
  index('worktime_declared_time_day_idx').on(table.organizationId, table.relationshipId, table.operationalDay),
]);

export const worktimeContest = tenantTable('worktime_contest', {
  ...subject(),
  target: enumColumn('target', CONTEST_TARGETS).notNull(),
  /** The contested Treatment Request, or Time Sheet for a statement. */
  targetId: idColumn('target_id'),
  /** The contested day (for a day, or the day of a contested treatment). */
  operationalDay: classified(localDateColumn('operational_day'), 'time'),
  text: classified(text('text').notNull(), 'time'),
  state: enumColumn('state', CONTEST_STATES).notNull(),
  /** The Host user who authored what is contested: never the one who answers. */
  contestedAuthor: text('contested_author'),
  openedAt: instantColumn('opened_at').notNull(),
  answeredBy: text('answered_by'),
  answer: classified(text('answer'), 'time'),
  answeredAt: instantColumn('answered_at'),
  version: integer('version').notNull().default(1),
}, table => [
  index('worktime_contest_relationship_idx').on(table.organizationId, table.relationshipId, table.state),
  index('worktime_contest_target_idx').on(table.organizationId, table.targetId),
]);
