/**
 * Tables of the `periods` kernel module, in the `huvela` schema (ADR 0006, ADR 0013). Re-exported
 * by `server/db/schema/index.ts`. Only this module reads or writes them.
 *
 * - `period_lock`: an owner closed an interval (a payroll competence, a time sheet) and pinned the
 *   Timeline rows it used, for an artifact of its own. Reopened only explicitly, with a reason.
 * - `period_lock_watch`: a Watched Stream and subject a lock listed beside its pins (ADR 0044),
 *   with the lock's interval copied so that a reported write finds its locks by index.
 * - `period_impact`: a later Change, Correction or cancellation touched a locked interval for a
 *   subject the lock pinned, or a module reported a write of a stream the lock watches; the owner
 *   resolves it. Exactly one of `timeline` and `stream` is set.
 * - `period_demo_fact`: a Timeline used only by the demo story, so a Period Lock and an Impact can
 *   be seen before any area closes a period. Empty outside a demo Organization.
 */
import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../db/schema/columns';
import type { Id } from '../ids';
import { timelineTable } from '../timeline';

export const LOCK_STATES = ['locked', 'reopened'] as const;
/** `report`: a write of a Watched Stream, reported by its writer (ADR 0044); the others are Timeline writes. */
export const IMPACT_WRITES = ['change', 'correction', 'cancellation', 'report'] as const;
/** How an owner settled an impact: adjusted in an open period, by reopening, or found to change nothing. */
export const IMPACT_RESOLUTIONS = ['adjusted', 'reopened', 'no_effect'] as const;

/** A Timeline row a lock used, as stored; `rowId` is `null` for a subject read as `unknown`. */
export interface StoredPin {
  readonly timeline: string;
  readonly subjectId: Id;
  readonly rowId: Id | null;
}

const column = (name: string) => sql`${sql.identifier(name)}`;

export const periodLock = tenantTable('period_lock', {
  /** The module that closed the period (`payroll`). */
  owner: text('owner').notNull(),
  /** What the owner closed (`competence`, `time_sheet`). */
  kind: text('kind').notNull(),
  validFrom: localDateColumn('valid_from').notNull(),
  /** First day after the period. */
  validTo: localDateColumn('valid_to').notNull(),
  /** The owner's closed artifact (a payroll run, a time sheet). */
  artifactKind: text('artifact_kind').notNull(),
  artifactId: idColumn('artifact_id').notNull(),
  pins: jsonb('pins').$type<readonly StoredPin[]>().notNull(),
  state: enumColumn('state', LOCK_STATES).notNull(),
  lockedAt: instantColumn('locked_at').notNull(),
  lockedBy: classified(text('locked_by').notNull(), 'directory'),
  reopenedAt: instantColumn('reopened_at'),
  reopenedBy: classified(text('reopened_by'), 'directory'),
  reopenReason: text('reopen_reason'),
  version: integer('version').notNull().default(1),
}, table => [
  check('period_lock_interval_check', sql`${column('valid_to')} > ${column('valid_from')}`),
  index('period_lock_owner_idx').on(table.organizationId, table.owner, table.state),
]);

export const periodLockWatch = tenantTable('period_lock_watch', {
  lockId: idColumn('lock_id').notNull(),
  /** A stream declared with `defineStream` (`worktime.treatment`). */
  stream: text('stream').notNull(),
  /** The subject watched: a relationship, or an Establishment or Legal Entity for shared facts. */
  subjectId: idColumn('subject_id').notNull(),
  /** The lock's interval, copied so that the lookup needs no join. */
  validFrom: localDateColumn('valid_from').notNull(),
  /** First day after the period. */
  validTo: localDateColumn('valid_to').notNull(),
}, (table, { reference }) => [
  reference(table.lockId, periodLock),
  unique('period_lock_watch_unique').on(table.organizationId, table.lockId, table.stream, table.subjectId),
  index('period_lock_watch_lookup_idx').on(table.organizationId, table.stream, table.subjectId, table.validFrom, table.validTo),
]);

export const periodImpact = tenantTable('period_impact', {
  lockId: idColumn('lock_id').notNull(),
  owner: text('owner').notNull(),
  /** The Timeline written, for a Timeline write; `null` for a reported stream write. */
  timeline: text('timeline'),
  /** The Watched Stream, for a reported write; `null` for a Timeline write. */
  stream: text('stream'),
  /** What the writer says it wrote, a snake_case kind of its own (`treatment`); its id is `written_row_id`. */
  causeKind: text('cause_kind'),
  subjectId: idColumn('subject_id').notNull(),
  /** The dates whose value changed, inside or across the locked interval. */
  validFrom: localDateColumn('valid_from').notNull(),
  validTo: localDateColumn('valid_to'),
  writeKind: enumColumn('write_kind', IMPACT_WRITES).notNull(),
  /** The row that carries the new value (for a reported write, the cause's id); none for a cancellation. */
  writtenRowId: idColumn('written_row_id'),
  supersededRowIds: jsonb('superseded_row_ids').$type<readonly Id[]>().notNull(),
  recordedAt: instantColumn('recorded_at').notNull(),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
  resolution: enumColumn('resolution', IMPACT_RESOLUTIONS),
  resolvedAt: instantColumn('resolved_at'),
  resolvedBy: classified(text('resolved_by'), 'directory'),
  resolutionNote: text('resolution_note'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.lockId, periodLock),
  check('period_impact_source_check', sql`(${column('timeline')} is null) <> (${column('stream')} is null)`),
  check('period_impact_report_check', sql`(${column('stream')} is null) = (${column('cause_kind')} is null) and (${column('stream')} is null) = (${column('write_kind')} <> 'report')`),
  index('period_impact_owner_idx').on(table.organizationId, table.owner, table.resolution),
]);

export const periodDemoFact = timelineTable('period_demo_fact', {
  /** A fictional weekly working time, as shown text. */
  label: text('label').notNull(),
});
