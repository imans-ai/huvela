/**
 * Tables of the `audit` kernel module, in the `huvela` schema (ADR 0013, ADR 0011). Re-exported by
 * `server/db/schema/index.ts`. Only this module reads or writes them.
 *
 * - `audit_event`: who did what (or that nobody identified did, through an Unattributed Source),
 *   why, to which subject, and which fields changed (by name, with a reference to the row that holds
 *   the values). Immutable.
 * - `access_log`: one row per read, download, export or read-link issuance that returned a
 *   sensitive Data Class. Immutable.
 * - `evidence_chain_entry`: the Organization's hash chain over content hashes (of audit events and
 *   of Evidence held by other modules). Immutable; holds hashes and ids, never content.
 * - `evidence_chain_head`: the last link of each Organization's chain, locked while a link is added.
 *
 * Triggers refuse an update or delete on the immutable tables
 * outside the disposal path (`huvela.make_immutable`).
 */
import { sql } from 'drizzle-orm';
import { bigint, check, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import {
  DATA_CLASSES, classified, enumColumn, idColumn, instantColumn, subjectColumns, tenantTable,
} from '../../db/schema/columns';
import type { Id } from '../ids';

export const ACTOR_KINDS = ['user', 'machine'] as const;
/** An audit event may also have no actor: recorded through an Unattributed Source. */
export const AUDIT_ACTOR_KINDS = ['user', 'machine', 'unattributed'] as const;
/** `aggregate`: a Metric read as aggregates, which returns no row. */
export const ACCESS_KINDS = ['read', 'download', 'export', 'link_issued', 'aggregate'] as const;

/** A changed field as stored: its column name and, for a column of no sensitive class, the values. */
export interface StoredFieldChange {
  readonly name: string;
  readonly from?: StoredValue;
  readonly to?: StoredValue;
}

export type StoredValue = string | number | boolean | null;

/** The changed fields of one row: the table and row that hold the values. */
export interface StoredRowChange {
  readonly table: string;
  readonly id: Id;
  readonly fields: readonly StoredFieldChange[];
}

export type QueryDescriptor = Readonly<Record<string, StoredValue | readonly StoredValue[]>>;

export const auditEvent = tenantTable('audit_event', {
  /** The clock instant of the command (the injected clock, not the database's). */
  occurredAt: instantColumn('occurred_at').notNull(),
  actorKind: enumColumn('actor_kind', AUDIT_ACTOR_KINDS).notNull(),
  /** The Host User id, the machine principal id, or for an unattributed event the door's operation. */
  actorId: classified(text('actor_id').notNull(), 'directory'),
  /** The Host User a machine principal acted for, if any. */
  actsAsUserId: classified(text('acts_as_user_id'), 'directory'),
  /** A machine principal's label; never a person's name. */
  actorLabel: text('actor_label'),
  /** `<module>.<entity>.<past tense>`: `example.note.renamed`. */
  action: text('action').notNull(),
  ...subjectColumns(),
  /** Why, as the actor stated it. */
  reason: text('reason'),
  /** The outermost operation of the transaction (`<module>.<operation>`). */
  operation: text('operation').notNull(),
  correlationId: text('correlation_id').notNull(),
  changes: jsonb('changes').$type<readonly StoredRowChange[]>().notNull(),
  /** SHA-256 of the canonical form of this row, also appended to the evidence chain. */
  contentHash: text('content_hash').notNull(),
}, table => [
  index('audit_event_subject_idx').on(table.organizationId, table.subjectKind, table.subjectId),
  index('audit_event_person_idx').on(table.organizationId, table.personId),
]);

export const accessLog = tenantTable('access_log', {
  occurredAt: instantColumn('occurred_at').notNull(),
  actorKind: enumColumn('actor_kind', ACTOR_KINDS).notNull(),
  actorId: classified(text('actor_id').notNull(), 'directory'),
  actsAsUserId: classified(text('acts_as_user_id'), 'directory'),
  /** The Grant that allowed the access, or the rule when no Grant did (break-glass, self). */
  grantId: idColumn('grant_id'),
  rule: text('rule'),
  /** The operation or read link that returned the data. */
  entryPoint: text('entry_point').notNull(),
  access: enumColumn('access', ACCESS_KINDS).notNull(),
  /** A sensitive class; any class when the read required a reason. */
  dataClass: enumColumn('data_class', DATA_CLASSES).notNull(),
  subjectKind: text('subject_kind').notNull(),
  /** The subjects' ids, or null when there were too many and the query describes them. */
  subjectIds: jsonb('subject_ids').$type<readonly Id[]>(),
  /** The Persons whose data was returned, when known and not too many. */
  personIds: jsonb('person_ids').$type<readonly Id[]>(),
  subjectCount: integer('subject_count').notNull(),
  /** Filters of a long list (codes and ids, never values). */
  query: jsonb('query').$type<QueryDescriptor>(),
  /** The reason the reader gave, for a read that requires one (retained-restricted records). */
  reason: text('reason'),
  correlationId: text('correlation_id').notNull(),
}, table => [
  check('access_log_allowed_by_check', sql`(${sql.identifier('grant_id')} is null) <> (${sql.identifier('rule')} is null)`),
  index('access_log_occurred_idx').on(table.organizationId, table.occurredAt),
]);

export const evidenceChainEntry = tenantTable('evidence_chain_entry', {
  sequence: bigint('sequence', { mode: 'number' }).notNull(),
  /** What the hash is of: `audit.event`, or another module's Evidence source (`documents.version`). */
  source: text('source').notNull(),
  sourceId: idColumn('source_id').notNull(),
  contentHash: text('content_hash').notNull(),
  previousHash: text('previous_hash').notNull(),
  hash: text('hash').notNull(),
}, table => [unique('evidence_chain_entry_sequence_unique').on(table.organizationId, table.sequence)]);

export const evidenceChainHead = tenantTable('evidence_chain_head', {
  lastSequence: bigint('last_sequence', { mode: 'number' }).notNull(),
  lastHash: text('last_hash').notNull(),
}, table => [unique('evidence_chain_head_organization_unique').on(table.organizationId)]);
