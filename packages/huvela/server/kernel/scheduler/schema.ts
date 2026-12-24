/**
 * Tables of the `scheduler` kernel module, in the `huvela` schema (ADR 0013). Re-exported by
 * `server/db/schema/index.ts`. Only the scheduler reads or writes them.
 *
 * - `due_work`: one row per piece of time-driven work (ADR 0012), the truth about it. A delayed
 *   job is only a wake-up for a row. The row names its Work Kind, its subject and the instant it
 *   falls due; `(kind, idempotency_key)` is unique per Organization, so scheduling the same work
 *   twice keeps one row. `payload` holds references (ids and codes), never personal values.
 */
import { index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { enumColumn, idColumn, instantColumn, tenantTable } from '../../db/schema/columns';

export const WORK_STATES = ['scheduled', 'done', 'cancelled', 'failed'] as const;
export type WorkState = (typeof WORK_STATES)[number];

export const dueWork = tenantTable('due_work', {
  /** The Work Kind (`<module>.<name>`). */
  kind: text('kind').notNull(),
  /** The owning module's key for this work, unique per kind: `leave-request:<id>:reminder-1`. */
  idempotencyKey: text('idempotency_key').notNull(),
  subjectKind: text('subject_kind').notNull(),
  subjectId: idColumn('subject_id').notNull(),
  dueAt: instantColumn('due_at').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  status: enumColumn('status', WORK_STATES).notNull(),
  /** Failed runs so far. */
  attempts: integer('attempts').notNull(),
  /** After a failed run, when the next one is due; null while the row waits for `due_at`. */
  nextAttemptAt: instantColumn('next_attempt_at'),
  lastError: text('last_error'),
  /** When it ran, was cancelled, or was given up. */
  settledAt: instantColumn('settled_at'),
}, table => [
  unique('due_work_kind_key_unique').on(table.organizationId, table.kind, table.idempotencyKey),
  index('due_work_status_due_idx').on(table.organizationId, table.status, table.dueAt),
]);
