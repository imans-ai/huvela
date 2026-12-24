/**
 * Tables of the `devices` kernel module, in the `huvela` schema (ADR 0013), prefixed `devices_`.
 * Re-exported by `server/db/schema/index.ts`. Only this module reads or writes them.
 *
 * - `devices_device`: one enrolled Device of one Establishment, its kind and the Device
 *   Capabilities it was enrolled with, and the SHA-256 of its current credential (the credential
 *   itself is shown once and never stored). Unique across Organizations, because the bearer
 *   resolver finds a Device from its credential alone. Revocation is final.
 * - `devices_pin`: the Worker PIN of one Person in the Organization: the slow hash of the PIN, or of
 *   the one-time code HR handed over in person to set it, and when the worker's runs of failures
 *   start counting (HR's last reset). Never a Host password; never exported or logged.
 * - `devices_attempt`: every identification and PIN-setting attempt at a Device, with what it came
 *   to, for the rate limits and the short lock. Kept thirty days.
 *
 * The Establishment is checked through the `structure` kernel's entry point and the Person through
 * the people port, so neither carries a foreign key (the people tables are in a higher range).
 */
import { index, integer, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, tenantTable } from '../../db/schema/columns';
import { ATTEMPT_OUTCOMES } from './domain/limits';

/** What a Device is enrolled as (ADR 0173). */
export const DEVICE_KINDS = ['kiosk', 'notice_screen'] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];

export const devicesDevice = tenantTable('devices_device', {
  /** What the people at the Establishment call it ("Tablet da portaria"). */
  name: text('name').notNull(),
  establishmentId: idColumn('establishment_id').notNull(),
  /** The Establishment's Legal Entity, which never changes: whose Registration Numbers a kiosk reads. */
  legalEntityId: idColumn('legal_entity_id').notNull(),
  kind: enumColumn('kind', DEVICE_KINDS).notNull(),
  /** The Device Capability codes it was enrolled with, sorted. */
  capabilities: jsonb('capabilities').$type<string[]>().notNull(),
  /** SHA-256 (hex) of the current credential. */
  credentialHash: text('credential_hash').notNull(),
  /** The credential's last four characters, to tell two apart on screen. */
  credentialHint: text('credential_hint').notNull(),
  credentialIssuedAt: instantColumn('credential_issued_at').notNull(),
  rotations: integer('rotations').notNull().default(0),
  revokedAt: instantColumn('revoked_at'),
  revokedReason: text('revoked_reason'),
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('devices_device_credential_unique').on(table.credentialHash),
  index('devices_device_establishment_idx').on(table.organizationId, table.establishmentId),
]);

export const devicesPin = tenantTable('devices_pin', {
  personId: classified(idColumn('person_id').notNull(), 'directory'),
  /** scrypt of the PIN; `null` until the worker sets one. */
  pinHash: text('pin_hash'),
  pinSetAt: instantColumn('pin_set_at'),
  /** scrypt of the one-time code HR handed over; `null` once used, or before one is issued. */
  codeHash: text('code_hash'),
  codeIssuedAt: instantColumn('code_issued_at'),
  codeExpiresAt: instantColumn('code_expires_at'),
  /** Failures before this instant do not count against the worker (HR's last reset). */
  countsFrom: instantColumn('counts_from'),
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('devices_pin_person_unique').on(table.organizationId, table.personId),
]);

export const devicesAttempt = tenantTable('devices_attempt', {
  deviceId: idColumn('device_id').notNull(),
  /** `null` when the identifier named nobody. */
  personId: classified(idColumn('person_id'), 'directory'),
  outcome: enumColumn('outcome', ATTEMPT_OUTCOMES).notNull(),
  at: instantColumn('at').notNull(),
}, (table, { reference }) => [
  reference(table.deviceId, devicesDevice),
  index('devices_attempt_device_idx').on(table.organizationId, table.deviceId, table.at),
  index('devices_attempt_person_idx').on(table.organizationId, table.personId, table.at),
]);
