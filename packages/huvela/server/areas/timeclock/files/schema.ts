/**
 * Tables of operation group `files` of the `timeclock` area, in the `huvela` schema (ADR 0013),
 * prefixed `timeclock_`. Re-exported by the area's `schema.ts`.
 *
 * - `timeclock_source_file`: a raw file an external Recorder produced, as it was received: the
 *   storage key of its bytes (never shown), their SHA-256, the layout and version the pack read,
 *   the header's range and the foreign sequence numbers it holds. Immutable (migration trigger);
 *   unique per Recorder and hash, which is what makes an import idempotent.
 * - `timeclock_file_import`: the import of one source file, the only row of the group that
 *   changes: `queued` until the job journals its records, then `imported` (with what it
 *   journalled, skipped and could not attribute) or `failed`.
 * - `timeclock_recorder_enrolment`: a decision that a worker identifier on a Recorder (a CPF on a
 *   plant clock) is a given relationship from a date on. Written when an unmatched mark is
 *   attributed; read when the next file is journalled. Immutable: the latest decision wins.
 * - `timeclock_punch_attribution`: the attribution of one imported mark that matched no
 *   relationship, beside the journal row (never in it). Immutable: the latest per mark wins. It keeps
 *   the mark's local date and time in the relationship's legal zone.
 */
import { index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import {
  classified, enumColumn, idColumn, instantColumn, localDateColumn, localTimeColumn, tenantTable, timeZoneColumn,
} from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import { timeclockJournal } from '../journal/schema';
import { timeclockRecorder } from '../recorders/schema';

export interface ProgramDetails {
  readonly name: string;
  readonly release: string;
  readonly developerKind: 'cnpj' | 'cpf';
  readonly developerNumber: string;
  readonly developerName: string;
  readonly email: string;
  readonly inpiNumber?: string;
  readonly buildFingerprint?: string;
  readonly attrDocumentVersionId?: Id;
}

export const timeclockProgramRegistration = tenantTable('timeclock_program_registration', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  program: text('program', { enum: ['treatment', 'recorder'] }).notNull(),
  details: classified(jsonb('details').$type<ProgramDetails>().notNull(), 'time'),
  recordedAt: instantColumn('recorded_at').notNull(),
}, table => [index('timeclock_program_registration_entity_idx').on(table.organizationId, table.legalEntityId, table.program, table.createdAt)]);

/** A problem the pack found in a file and kept with it (a warning; errors refuse the file). */
export interface FileWarning {
  readonly line: number;
  readonly code: string;
}

export const FILE_IMPORT_STATES = ['queued', 'imported', 'failed'] as const;
export type FileImportState = (typeof FILE_IMPORT_STATES)[number];

/** Why an import failed: a copy key and its parameters, never a stack. */
export interface FileImportFailure {
  readonly code: string;
  readonly i18nKey: string;
}

export const timeclockSourceFile = tenantTable('timeclock_source_file', {
  recorderId: idColumn('recorder_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  establishmentId: idColumn('establishment_id'),
  fileName: text('file_name').notNull(),
  /** Where the bytes are kept. Never leaves the group. */
  storageKey: text('storage_key').notNull(),
  contentHash: text('content_hash').notNull(),
  byteSize: integer('byte_size').notNull(),
  layout: text('layout').notNull(),
  layoutVersion: text('layout_version').notNull(),
  /** The number the file gives the Recorder (a clock's serial), as written. */
  recorderNumber: text('recorder_number'),
  fileFrom: localDateColumn('file_from').notNull(),
  fileTo: localDateColumn('file_to').notNull(),
  firstSequence: integer('first_sequence'),
  lastSequence: integer('last_sequence'),
  recordCount: integer('record_count').notNull(),
  punchCount: integer('punch_count').notNull(),
  warnings: jsonb('warnings').$type<readonly FileWarning[]>().notNull(),
  receivedAt: instantColumn('received_at').notNull(),
  receivedBy: text('received_by').notNull(),
}, (table, { reference }) => [
  reference(table.recorderId, timeclockRecorder),
  unique('timeclock_source_file_hash_unique').on(table.organizationId, table.recorderId, table.contentHash),
  index('timeclock_source_file_recorder_idx').on(table.organizationId, table.recorderId, table.fileFrom),
]);

export const timeclockFileImport = tenantTable('timeclock_file_import', {
  sourceFileId: idColumn('source_file_id').notNull(),
  recorderId: idColumn('recorder_id').notNull(),
  state: enumColumn('state', FILE_IMPORT_STATES).notNull(),
  /** Records journalled, records already in the journal (an overlapping file), and marks no relationship matched. */
  journalled: integer('journalled').notNull().default(0),
  skipped: integer('skipped').notNull().default(0),
  unmatched: integer('unmatched').notNull().default(0),
  /** The Recorder's own sequence numbers the import used. */
  firstJournalSequence: integer('first_journal_sequence'),
  lastJournalSequence: integer('last_journal_sequence'),
  failure: jsonb('failure').$type<FileImportFailure | null>(),
  endedAt: instantColumn('ended_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.sourceFileId, timeclockSourceFile),
  unique('timeclock_file_import_source_unique').on(table.organizationId, table.sourceFileId),
  index('timeclock_file_import_recorder_idx').on(table.organizationId, table.recorderId, table.state),
]);

export const timeclockRecorderEnrolment = tenantTable('timeclock_recorder_enrolment', {
  recorderId: idColumn('recorder_id').notNull(),
  workerScheme: text('worker_scheme').notNull(),
  workerValue: classified(text('worker_value').notNull(), 'time'),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The first local date the identifier means this relationship. */
  fromDate: localDateColumn('from_date').notNull(),
  reason: text('reason').notNull(),
  decidedAt: instantColumn('decided_at').notNull(),
  decidedBy: text('decided_by').notNull(),
}, table => [
  index('timeclock_recorder_enrolment_identifier_idx').on(table.organizationId, table.recorderId, table.workerScheme, table.workerValue),
  index('timeclock_recorder_enrolment_relationship_idx').on(table.organizationId, table.relationshipId),
]);

export const timeclockPunchAttribution = tenantTable('timeclock_punch_attribution', {
  journalId: idColumn('journal_id').notNull(),
  recorderId: idColumn('recorder_id').notNull(),
  enrolmentId: idColumn('enrolment_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The relationship's legal zone at the mark's instant, and the wall clock there. */
  timeZone: timeZoneColumn('time_zone').notNull(),
  offsetSeconds: integer('offset_seconds').notNull(),
  localDate: classified(localDateColumn('local_date').notNull(), 'time'),
  localTime: classified(localTimeColumn('local_time').notNull(), 'time'),
  attributedAt: instantColumn('attributed_at').notNull(),
}, (table, { reference }) => [
  reference(table.journalId, timeclockJournal),
  reference(table.enrolmentId, timeclockRecorderEnrolment),
  index('timeclock_punch_attribution_journal_idx').on(table.organizationId, table.journalId, table.attributedAt),
  index('timeclock_punch_attribution_relationship_idx').on(table.organizationId, table.relationshipId, table.localDate),
]);
