/**
 * Tables of operation group `announcements` of the `intranet` area, in the `huvela` schema (ADR
 * 0013), prefixed `intranet_`. Re-exported by the area's `schema.ts`.
 *
 * - `intranet_announcement`: what an announcement asks of its readers, chosen before it first
 *   publishes: a Read Confirmation with its deadline in business days and its enrolment end, the
 *   common-area flag (a printable notice), the linked Policy Document, and the urgent safety alert
 *   once sent with its reason.
 * - `intranet_read_confirmation_request`: one per addressed Person and material version, with the
 *   due date in the reader's business days, the reason it exists, how it closed and the flag
 *   `open_state_shared` stamped at creation. The relationship and its Legal Entity anchor the
 *   publishing team's Grant population.
 * - `intranet_read_confirmation` (immutable): the confirmation of a request: the version and
 *   language variant shown, whether it was a fallback, the instant, the method and, at a kiosk,
 *   the Device.
 * - `intranet_announcement_open`: the first open of a material version by an addressed reader, as a
 *   date, deleted 90 days after expiry; never copied into a request.
 * - `intranet_readership_counter`: the "opened" counter of a material version, incremented at the
 *   first open and never recomputed from rows due for deletion.
 * - `intranet_readership_checkpoint` (immutable): a breakdown frozen at a checkpoint, with its
 *   cells already suppressed.
 * - `intranet_attestation_session` and `intranet_attestation`: a "told in person" session and the
 *   named people in it, each standing, disputed or withdrawn.
 * - `intranet_follow_up_setting`: "Show opened detail" for the Organization (no Legal Entity) and
 *   for a Legal Entity that turned it off.
 *
 * Who opened, confirmed or was told in person is `intranet_activity`, held by no Access Profile:
 * the Follow-up List is a fixed projection of the entry point, never a Grant.
 */
import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { intranetPublication, intranetPublicationVersion } from '../publications/schema';
import { ATTESTATION_STATES, CLOSED_REASONS, CONFIRMATION_METHODS, ENROLMENTS, REQUEST_REASONS, REQUEST_STATES } from './domain/followup';
import { CHECKPOINTS, DIMENSIONS, type StoredCell } from './domain/readership';

const column = (name: string) => sql.identifier(name);

export const intranetAnnouncement = tenantTable('intranet_announcement', {
  publicationId: idColumn('publication_id').notNull(),
  confirmationRequired: boolean('confirmation_required').notNull().default(false),
  /** The deadline, in the reader's business days from the publication. */
  dueDays: integer('due_days'),
  enrolment: enumColumn('enrolment', ENROLMENTS).notNull().default('due_date'),
  /** The last day a late entrant is asked; set when it first publishes. */
  enrolUntil: localDateColumn('enrol_until'),
  commonArea: boolean('common_area').notNull().default(false),
  /** The Policy Document the announcement links, in the `documents` kernel. */
  policyId: idColumn('policy_id'),
  /**
   * The material version readers are asked about and opens count for: the first published version,
   * then each material one; a minor correction keeps it.
   */
  basisVersionId: idColumn('basis_version_id'),
  /** The material version the publishing team's one manual reminder was sent for. */
  remindedVersionId: idColumn('reminded_version_id'),
  alertedAt: instantColumn('alerted_at'),
  alertReason: text('alert_reason'),
}, (table, { reference }) => [
  reference(table.publicationId, intranetPublication),
  uniqueIndex('intranet_announcement_publication_unique').on(table.organizationId, table.publicationId),
]);

export const intranetReadConfirmationRequest = tenantTable('intranet_read_confirmation_request', {
  publicationId: idColumn('publication_id').notNull(),
  /** The material version asked. */
  versionId: idColumn('version_id').notNull(),
  personId: idColumn('person_id').notNull(),
  /** The relationship the due date was counted for, and its Legal Entity. */
  relationshipId: idColumn('relationship_id'),
  legalEntityId: idColumn('legal_entity_id'),
  ...classified({
    state: enumColumn('state', REQUEST_STATES).notNull().default('pending'),
    dueOn: localDateColumn('due_on').notNull(),
    reason: enumColumn('reason', REQUEST_REASONS).notNull(),
    closedReason: enumColumn('closed_reason', CLOSED_REASONS),
    closedAt: instantColumn('closed_at'),
    /** Stamped at creation from "Show opened detail"; the notice the reader got follows it. */
    openStateShared: boolean('open_state_shared').notNull(),
    remindersSent: integer('reminders_sent').notNull().default(0),
  }, 'intranet_activity'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.publicationId, intranetPublication),
  reference(table.versionId, intranetPublicationVersion),
  uniqueIndex('intranet_read_confirmation_request_unique').on(table.organizationId, table.versionId, table.personId),
  index('intranet_read_confirmation_request_person_index').on(table.organizationId, table.personId, table.state),
]);

export const intranetReadConfirmation = tenantTable('intranet_read_confirmation', {
  requestId: idColumn('request_id').notNull(),
  ...classified({
    /** The version shown: the one asked, or a minor correction of it. */
    versionId: idColumn('version_id').notNull(),
    locale: text('locale').notNull(),
    fallback: boolean('fallback').notNull(),
    confirmedAt: instantColumn('confirmed_at').notNull(),
    method: enumColumn('method', CONFIRMATION_METHODS).notNull(),
  }, 'intranet_activity'),
  /** The kiosk a `kiosk` confirmation was given at, an opaque id of the `devices` kernel. */
  deviceId: idColumn('device_id'),
}, (table, { reference }) => [
  reference(table.requestId, intranetReadConfirmationRequest),
  uniqueIndex('intranet_read_confirmation_request_unique_index').on(table.organizationId, table.requestId),
]);

export const intranetAnnouncementOpen = tenantTable('intranet_announcement_open', {
  publicationId: idColumn('publication_id').notNull(),
  /** The material version the open counts for. */
  versionId: idColumn('version_id').notNull(),
  personId: idColumn('person_id').notNull(),
  ...classified({
    firstOpenedOn: localDateColumn('first_opened_on').notNull(),
  }, 'intranet_activity'),
}, (table, { reference }) => [
  reference(table.publicationId, intranetPublication),
  uniqueIndex('intranet_announcement_open_unique').on(table.organizationId, table.versionId, table.personId),
]);

export const intranetReadershipCounter = tenantTable('intranet_readership_counter', {
  publicationId: idColumn('publication_id').notNull(),
  versionId: idColumn('version_id').notNull(),
  opened: integer('opened').notNull().default(0),
}, (table, { reference }) => [
  reference(table.publicationId, intranetPublication),
  uniqueIndex('intranet_readership_counter_unique').on(table.organizationId, table.versionId),
]);

export const intranetReadershipCheckpoint = tenantTable('intranet_readership_checkpoint', {
  publicationId: idColumn('publication_id').notNull(),
  versionId: idColumn('version_id').notNull(),
  checkpoint: enumColumn('checkpoint', CHECKPOINTS).notNull(),
  dimension: enumColumn('dimension', DIMENSIONS).notNull(),
  /** The cells as stored, suppressed already: counts, or `null` for "fewer than 5". */
  cells: jsonb('cells').$type<StoredCell[]>().notNull(),
}, (table, { reference }) => [
  reference(table.publicationId, intranetPublication),
  uniqueIndex('intranet_readership_checkpoint_unique').on(table.organizationId, table.versionId, table.checkpoint, table.dimension),
]);

export const intranetAttestationSession = tenantTable('intranet_attestation_session', {
  publicationId: idColumn('publication_id').notNull(),
  versionId: idColumn('version_id').notNull(),
  locale: text('locale').notNull(),
  heldOn: localDateColumn('held_on').notNull(),
  place: text('place'),
  /** The attesting Person, and the Host User who recorded it. */
  attesterPersonId: idColumn('attester_person_id'),
  recordedBy: text('recorded_by').notNull(),
  /** A scan of the attendance sheet, as a Document. */
  documentId: idColumn('document_id'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.publicationId, intranetPublication),
]);

export const intranetAttestation = tenantTable('intranet_attestation', {
  sessionId: idColumn('session_id').notNull(),
  publicationId: idColumn('publication_id').notNull(),
  versionId: idColumn('version_id').notNull(),
  personId: idColumn('person_id').notNull(),
  ...classified({
    state: enumColumn('state', ATTESTATION_STATES).notNull().default('standing'),
    disputeText: text('dispute_text'),
    /** The person was away on the day it was held. */
    anomaly: boolean('anomaly').notNull().default(false),
  }, 'intranet_activity'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.sessionId, intranetAttestationSession),
  uniqueIndex('intranet_attestation_unique').on(table.organizationId, table.sessionId, table.personId),
  index('intranet_attestation_person_index').on(table.organizationId, table.versionId, table.personId),
]);

export const intranetFollowUpSetting = tenantTable('intranet_follow_up_setting', {
  /** `null`: the Organization's setting. */
  legalEntityId: idColumn('legal_entity_id'),
  shown: boolean('shown').notNull(),
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('intranet_follow_up_setting_organization_unique').on(table.organizationId).where(sql`${column('legal_entity_id')} is null`),
  uniqueIndex('intranet_follow_up_setting_entity_unique').on(table.organizationId, table.legalEntityId).where(sql`${column('legal_entity_id')} is not null`),
]);
