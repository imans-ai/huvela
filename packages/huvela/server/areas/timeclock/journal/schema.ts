/**
 * Tables of operation group `journal` of the `timeclock` area (ADR 0041), in the `huvela` schema
 * (ADR 0013).
 *
 * - `timeclock_journal`: the Recorder Journal. Append-only and immutable (migration trigger): one
 *   row per record, in one gapless sequence per Recorder, each with `prev_hash` and `hash` and an
 *   entry in the Organization's evidence chain. Kinds: `punch`, `employer_change`,
 *   `clock_adjustment`, `worker_enrolment`, `sensitive_event`. A punch is never edited or deleted;
 *   at the end of retention the disposal path turns a row into a tombstone that keeps sequence,
 *   kind, `recorded_at` and both hashes.
 *
 * The punch's own columns are the `time` Data Class. The Person, relationship and Legal Entity are
 * the access subject; `relationship_id` is `null` for an imported mark nobody could attribute yet.
 */
import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import {
  classified, enumColumn, idColumn, instantColumn, localDateColumn, localTimeColumn, tenantTable, timeZoneColumn,
} from '../../../db/schema/columns';
import type { PunchAnnotation } from './domain/annotations';

const column = (name: string) => sql.identifier(name);

export const JOURNAL_KINDS = ['punch', 'employer_change', 'clock_adjustment', 'worker_enrolment', 'sensitive_event'] as const;
export type JournalKind = (typeof JOURNAL_KINDS)[number];

/** Where the mark was taken. */
export const COLLECTORS = ['web', 'mobile', 'kiosk', 'device', 'desktop', 'other'] as const;
export type Collector = (typeof COLLECTORS)[number];

/** How it reached the Recorder. */
export const TRANSPORTS = ['direct', 'offline_sync', 'import', 'integration'] as const;
export type Transport = (typeof TRANSPORTS)[number];

/** How the worker was identified. A failed identification is not a punch. */
export const IDENTIFICATIONS = ['session', 'pin', 'badge', 'face'] as const;
export type Identification = (typeof IDENTIFICATIONS)[number];

/** A direction the worker declared; a hint for pairing, never a property of the mark. */
export const DIRECTIONS = ['in', 'out'] as const;
export type Direction = (typeof DIRECTIONS)[number];

/** Extra journal data: references and codes only (including the punch's coarse distance band). */
export type EventPayload = Readonly<Record<string, string | number | boolean | null>>;

export const timeclockJournal = tenantTable('timeclock_journal', {
  recorderId: idColumn('recorder_id').notNull(),
  sequence: integer('sequence').notNull(),
  kind: enumColumn('kind', JOURNAL_KINDS).notNull(),
  /** When the server recorded it. */
  recordedAt: instantColumn('recorded_at').notNull(),
  prevHash: text('prev_hash').notNull(),
  hash: text('hash').notNull(),

  // The punch
  /** The instant of the mark (the claimed time for an offline or imported one), seconds kept. */
  punchedAt: classified(instantColumn('punched_at'), 'time'),
  /** The legal zone of the punch and its offset at that instant; never changed after a transfer. */
  timeZone: timeZoneColumn('time_zone'),
  offsetSeconds: integer('offset_seconds'),
  localDate: classified(localDateColumn('local_date'), 'time'),
  localTime: classified(localTimeColumn('local_time'), 'time'),
  collector: enumColumn('collector', COLLECTORS),
  transport: enumColumn('transport', TRANSPORTS),
  online: boolean('online'),
  identification: enumColumn('identification', IDENTIFICATIONS),
  deviceId: idColumn('device_id'),
  idempotencyKey: text('idempotency_key'),
  declaredDirection: classified(enumColumn('declared_direction', DIRECTIONS), 'time'),
  /** The worker identifier as it was used (`registration_number`, `cpf`), kept as received. */
  workerScheme: text('worker_scheme'),
  workerValue: classified(text('worker_value'), 'time'),
  personId: idColumn('person_id'),
  relationshipId: idColumn('relationship_id'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  annotations: classified(jsonb('annotations').$type<readonly PunchAnnotation[]>(), 'time'),
  /** The hash of the Capture Evidence row (ADR 0045), or `null` when nothing was captured. */
  evidenceCommitment: text('evidence_commitment'),
  punchPolicyVersionId: idColumn('punch_policy_version_id'),

  // An imported mark
  foreignSequence: integer('foreign_sequence'),
  sourceFileId: idColumn('source_file_id'),
  sourceLine: integer('source_line'),

  // Another kind of record
  payload: jsonb('payload').$type<EventPayload | null>(),

  /** Set by the disposal path when the payload was removed and the row kept as a tombstone. */
  disposedAt: instantColumn('disposed_at'),
}, table => [
  unique('timeclock_journal_sequence_unique').on(table.organizationId, table.recorderId, table.sequence),
  uniqueIndex('timeclock_journal_idempotency_unique').on(table.organizationId, table.personId, table.idempotencyKey)
    .where(sql`${column('idempotency_key')} is not null`),
  index('timeclock_journal_relationship_idx').on(table.organizationId, table.relationshipId, table.punchedAt),
  index('timeclock_journal_person_idx').on(table.organizationId, table.personId, table.punchedAt),
]);
