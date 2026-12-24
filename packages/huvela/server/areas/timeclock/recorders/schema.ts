/**
 * Tables of operation group `recorders` of the `timeclock` area (ADR 0040), in the `huvela` schema
 * (ADR 0013).
 *
 * - `timeclock_recorder`: a built-in Recorder or an external device or program, with its Recorder
 *   Classification (a pack code; `null` under the `generic` pack) and the head of its own hash
 *   chain. `last_sequence` and `last_hash` are the gapless counter and the chain head, written only
 *   under a row lock by the journal's append; `high_water_mark` is the highest sequence ever
 *   issued, kept outside the journal table so that a restored backup shows the gap. `scope_key` is
 *   the Establishment or Legal Entity a built-in Recorder serves (the pack decides which), unique
 *   among Recorders still open, so that two first punches never create two.
 */
import { sql } from 'drizzle-orm';
import { index, integer, jsonb, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { enumColumn, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';

const column = (name: string) => sql.identifier(name);

export const RECORDER_KINDS = ['builtin', 'external_device', 'external_program'] as const;
export type RecorderKind = (typeof RECORDER_KINDS)[number];

/**
 * `suspended`: refuses formal recording until a recovery is journalled; `suspended_claim`: keeps
 * recording, but receipts and files carry the draft label; `closed`: records nothing.
 */
export const RECORDER_STATES = ['active', 'suspended', 'suspended_claim', 'closed'] as const;
export type RecorderState = (typeof RECORDER_STATES)[number];

/** Who made an external Recorder (fictional in the demo); never shown for a built-in one. */
export interface ExternalIdentity {
  readonly maker: string | null;
  readonly model: string | null;
  readonly serial: string | null;
  readonly program: string | null;
}

/**
 * What confirms a classification that needs backing: for a `rep_a`, the collective agreement and
 * clause that authorise the alternative system (the agreement's registration is what its files
 * write in the header).
 */
export interface RecorderBackingRef {
  readonly kind: 'collective_agreement';
  readonly agreementId: string;
  readonly clauseId: string;
  readonly reference: string | null;
}

export const timeclockRecorder = tenantTable('timeclock_recorder', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  establishmentId: idColumn('establishment_id'),
  kind: enumColumn('kind', RECORDER_KINDS).notNull(),
  name: text('name').notNull(),
  state: enumColumn('state', RECORDER_STATES).notNull(),
  /** The pack's Recorder Classification code (`managerial`, `rep_p`); `null` when the pack has none. */
  classification: text('classification'),
  classifiedSince: instantColumn('classified_since'),
  externalIdentity: jsonb('external_identity').$type<ExternalIdentity | null>(),
  /** The Program Registration that backs a formal claim; `null` for a managerial Recorder. */
  registrationId: idColumn('registration_id'),
  /** What confirmed a classification that needs backing (a `rep_a`'s agreement clause), as confirmed when the Recorder was added. */
  backing: jsonb('backing').$type<RecorderBackingRef | null>(),
  /** For a built-in Recorder still open: the Establishment or Legal Entity it serves. */
  scopeKey: text('scope_key'),
  lastSequence: integer('last_sequence').notNull().default(0),
  lastHash: text('last_hash').notNull(),
  highWaterMark: integer('high_water_mark').notNull().default(0),
  lastRecordedAt: instantColumn('last_recorded_at'),
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('timeclock_recorder_scope_unique').on(table.organizationId, table.scopeKey).where(sql`${column('scope_key')} is not null`),
  index('timeclock_recorder_place_idx').on(table.organizationId, table.legalEntityId, table.establishmentId),
]);

export const timeclockKioskBinding = tenantTable('timeclock_kiosk_binding', {
  deviceId: idColumn('device_id').notNull(),
  recorderId: idColumn('recorder_id').notNull(),
  revocationJournalId: idColumn('revocation_journal_id'),
}, (table, { reference }) => [
  unique('timeclock_kiosk_binding_device_unique').on(table.organizationId, table.deviceId),
  reference(table.recorderId, timeclockRecorder),
]);

/** References only. Worktime and Documents still own the sheet and its acknowledgement. */
export const timeclockKioskStatement = tenantTable('timeclock_kiosk_statement', {
  sheetId: idColumn('sheet_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  requestId: idColumn('request_id').notNull(),
  issuedAt: instantColumn('issued_at').notNull(),
}, table => [
  unique('timeclock_kiosk_statement_sheet_unique').on(table.organizationId, table.sheetId),
  index('timeclock_kiosk_statement_relationship_idx').on(table.organizationId, table.relationshipId, table.issuedAt),
]);
