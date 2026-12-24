/**
 * Tables of the `import` kernel module, in the `huvela` schema (ADR 0013), prefixed `import_`.
 * Re-exported by `server/db/schema/index.ts`. Only the kernel reads or writes them (ADR 0018).
 *
 * - `import_run`: one Import Run, from the upload to the commit or revert: its state, mode, cutover
 *   date, the storage prefix of its files (never shown), the per-file mapping, the counts, the
 *   content hash, the records it created (for revert), a commit failure, and when its file and
 *   staged rows are disposed. The run record outlives the disposal with its counts. An Opening
 *   State run (`initial_load`) also carries `history_complete_since`: the day the history it loaded
 *   is complete from, declared at the start (the cutover by default) and kept for the Legal
 *   Entities its rows were about, recorded at the commit.
 * - `import_row`: one staged row of one sheet: its cells as text by column code, the issues found,
 *   the planned action and, for an update, what changes. Values hold personal data of any class
 *   the sheet's columns declare; the preview projects them column by column. Deleted at disposal.
 */
import { index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { DATA_CLASSES, classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../db/schema/columns';
import type { Id } from '../ids';
import type { RowIssue } from './domain/columns';

export const RUN_STATES = ['draft', 'validating', 'validated', 'committing', 'committed', 'failed', 'reverted'] as const;
export type RunState = (typeof RUN_STATES)[number];

/** `initial_load`: before go-live, the same file may create and update. `changes`: later runs that feed drafts. */
export const RUN_MODES = ['initial_load', 'changes'] as const;
export type RunMode = (typeof RUN_MODES)[number];

export const ROW_ACTIONS = ['create', 'update', 'unchanged'] as const;
export type RowAction = (typeof ROW_ACTIONS)[number];

/** One uploaded file, as read at the upload. */
export interface RunFile {
  readonly name: string;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly format: string;
  readonly encoding: string;
  readonly decimalComma: boolean;
  readonly rowCount: number;
  readonly header: readonly string[];
}

/** Which sheet a file feeds and which column each of its headers feeds (aligned with `header`). */
export interface FileMapping {
  readonly sheet: string | null;
  readonly columns: readonly (string | null)[];
}

export interface Counts {
  readonly rows: number;
  readonly create: number;
  readonly update: number;
  readonly unchanged: number;
  /** Rows with at least one error. */
  readonly errors: number;
  /** Rows with warnings and no error. */
  readonly warnings: number;
}

export interface RunCounts extends Counts {
  readonly sheets: Readonly<Record<string, Counts>>;
}

/** A record the owner's command created, kept on the run for revert. */
export interface CreatedRecord {
  readonly sheet: string;
  readonly kind: string;
  readonly id: Id;
  readonly version: number | null;
}

/** Why a commit or a validation failed, naming the row when one row caused it. No values. */
export interface RunFailure {
  readonly stage: 'validation' | 'commit';
  readonly code: string;
  readonly i18nKey: string;
  readonly params: Readonly<Record<string, string | number>>;
  readonly sheet: string | null;
  readonly line: number | null;
  readonly fileName: string | null;
}

/** One changed field of an update, as text. */
export interface FieldChangeText {
  readonly from: string | null;
  readonly to: string | null;
}

/** An existing record a row resolves to. */
export interface RecordRef {
  readonly kind: string;
  readonly id: Id;
  readonly version?: number | null;
}

export const importRun = tenantTable('import_run', {
  state: enumColumn('state', RUN_STATES).notNull(),
  mode: enumColumn('mode', RUN_MODES).notNull(),
  cutoverDate: localDateColumn('cutover_date').notNull(),
  /** The storage prefix of the run's files. Never leaves the kernel. */
  fileKey: text('file_key').notNull(),
  files: jsonb('files').$type<readonly RunFile[]>().notNull(),
  mapping: jsonb('mapping').$type<readonly FileMapping[]>().notNull(),
  counts: jsonb('counts').$type<RunCounts>().notNull(),
  /** SHA-256 over the files' own hashes, in upload order. */
  hash: text('hash').notNull(),
  failure: jsonb('failure').$type<RunFailure>(),
  createdRecords: jsonb('created_records').$type<readonly CreatedRecord[]>().notNull(),
  /** Who started the run (Host User id or machine principal). */
  startedBy: text('started_by').notNull(),
  committedBy: text('committed_by'),
  endedAt: instantColumn('ended_at'),
  disposalDue: instantColumn('disposal_due').notNull(),
  disposedAt: instantColumn('disposed_at'),
  /**
   * The day the run's history is complete from (an Opening State run): declared at the start, the
   * cutover when none was; it holds for `history_legal_entity_ids` once the run is committed.
   */
  historyCompleteSince: localDateColumn('history_complete_since'),
  /** The Legal Entities the committed run's rows were about. */
  historyLegalEntityIds: jsonb('history_legal_entity_ids').$type<readonly Id[]>().notNull().default([]),
  version: integer('version').notNull().default(1),
}, table => [
  index('import_run_created_idx').on(table.organizationId, table.createdAt),
]);

export const importRow = tenantTable('import_row', {
  runId: idColumn('run_id').notNull(),
  sheet: text('sheet').notNull(),
  /** Order of the row within its sheet in the run, from 1: the preview's cursor. */
  position: integer('position').notNull(),
  fileIndex: integer('file_index').notNull(),
  /** The file line the row starts on (the header is line 1). */
  line: integer('line').notNull(),
  /** Cells as text by column code. Classes: those of the sheet's columns. */
  values: classified(jsonb('values').$type<Readonly<Record<string, string | null>>>().notNull(), ...DATA_CLASSES),
  issues: jsonb('issues').$type<readonly RowIssue[]>().notNull(),
  action: enumColumn('action', ROW_ACTIONS),
  /** For an update: the changed columns, as the record holds them and as the file has them, as text. */
  changes: classified(jsonb('changes').$type<Readonly<Record<string, FieldChangeText>>>(), ...DATA_CLASSES),
  recordRef: jsonb('record_ref').$type<RecordRef>(),
  /** Whom the row is about, when the plan knows: the access population of the preview. */
  personId: idColumn('person_id'),
  legalEntityId: idColumn('legal_entity_id'),
}, (table, { reference }) => [
  reference(table.runId, importRun),
  unique('import_row_position_unique').on(table.organizationId, table.runId, table.sheet, table.position),
]);
