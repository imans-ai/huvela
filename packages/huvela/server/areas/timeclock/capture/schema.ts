/**
 * Tables of operation group `capture` of the `timeclock` area (ADR 0045), in the `huvela` schema
 * (ADR 0013).
 *
 * - `timeclock_punch_policy`: the Punch Policy of an Establishment, one immutable row per version
 *   (migration trigger): the methods allowed, `location` (`off` by default, `zone_only`,
 *   `coordinates`), `photo` (`off`, `kiosk`), the notice shown before capture, and, for
 *   `coordinates` or a photo, who recorded that an impact assessment exists. A punch pins the
 *   version it was taken under. No row means the defaults: browser punch, nothing captured.
 * - `timeclock_capture_evidence`: coordinates, photo and IP address of one punch, the `protected`
 *   Data Class, in a row apart from the punch. The punch's hash covers only its commitment (the
 *   hash of `salt` and the values), so this row can be deleted at the end of its own, shorter
 *   retention and both chains still verify.
 */
import { sql } from 'drizzle-orm';
import { index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { timeclockJournal } from '../journal/schema';
import type { PunchZone } from './zones';

export const PUNCH_METHODS = ['web', 'mobile', 'kiosk', 'import'] as const;
export type PunchMethod = (typeof PUNCH_METHODS)[number];

export const LOCATION_MODES = ['off', 'zone_only', 'coordinates'] as const;
export type LocationMode = (typeof LOCATION_MODES)[number];

export const PHOTO_MODES = ['off', 'kiosk'] as const;
export type PhotoMode = (typeof PHOTO_MODES)[number];

export const timeclockPunchPolicy = tenantTable('timeclock_punch_policy', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  establishmentId: idColumn('establishment_id').notNull(),
  version: integer('version').notNull(),
  methods: jsonb('methods').$type<readonly PunchMethod[]>().notNull(),
  location: enumColumn('location', LOCATION_MODES).notNull(),
  zones: jsonb('zones').$type<readonly PunchZone[]>().notNull().default(sql`'[]'::jsonb`),
  photo: enumColumn('photo', PHOTO_MODES).notNull(),
  /** What the worker reads before anything is captured; required when location or photo is on. */
  noticeText: text('notice_text'),
  /** Who recorded that an impact assessment exists (required for `coordinates` or a photo). */
  assessmentRecordedBy: classified(text('assessment_recorded_by'), 'directory'),
  assessmentNote: text('assessment_note'),
  /** Months Capture Evidence is kept (default 12), between four and 60. */
  evidenceRetentionMonths: integer('evidence_retention_months').notNull(),
  recordedAt: instantColumn('recorded_at').notNull(),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
}, table => [
  unique('timeclock_punch_policy_version_unique').on(table.organizationId, table.establishmentId, table.version),
]);

export const timeclockCaptureEvidence = tenantTable('timeclock_capture_evidence', {
  journalId: idColumn('journal_id').notNull(),
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** Decimal degrees as text (exact as received). */
  latitude: classified(text('latitude'), 'protected'),
  longitude: classified(text('longitude'), 'protected'),
  accuracyMeters: classified(integer('accuracy_meters'), 'protected'),
  /** A stored Document of the photo (second release); never a biometric template. */
  photoDocumentId: classified(idColumn('photo_document_id'), 'protected'),
  ipAddress: classified(text('ip_address'), 'protected'),
  /** Makes the commitment irreversible by guessing values. */
  salt: text('salt').notNull(),
  commitment: text('commitment').notNull(),
  /** When this row may be deleted, unless a Contest, a dispute or a Legal Hold suspends it. */
  disposeOn: localDateColumn('dispose_on').notNull(),
}, (table, { reference }) => [
  reference(table.journalId, timeclockJournal),
  unique('timeclock_capture_evidence_journal_unique').on(table.organizationId, table.journalId),
  index('timeclock_capture_evidence_dispose_idx').on(table.organizationId, table.disposeOn),
  index('timeclock_capture_evidence_person_idx').on(table.organizationId, table.personId),
]);
