/**
 * Tables of the `governance` area, in the `huvela` schema (ADR 0013). Re-exported by
 * `server/db/schema/index.ts`. Only this area reads or writes them.
 *
 * - `data_subject_request`: a request a Person made under a data-subject right (LGPD art. 18),
 *   with its protocol, the Legal Entities it spans, its deadline, the export gathered for it and the
 *   answer it was closed with.
 * - `consent`: a Person's consent to one optional processing purpose at one Legal Entity, proved by
 *   an Acceptance or by an evidence Document staff recorded, with the text version, who gave it and
 *   an expiry, until withdrawn or expired (ADR 0072). Never for processing on another legal basis.
 * - `incident_record`: a security incident that affected personal data, communicated or not, with
 *   its assessment and the communications it owed (Resolução CD/ANPD 15/2024).
 * - The Ethics channel's intake: `governance_ethics_channel`, `governance_ethics_referral` and
 *   `governance_ethics_reporter`, in `./ethics/schema.ts`.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { type DataClass, classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../db/schema/columns';
import type { Id } from '../../kernel/ids';
import { CONSENT_GIVERS, CONSENT_MEANS } from './domain/consent';
import { INCIDENT_STATES } from './domain/incidents';
import { REQUEST_CHANNELS, REQUEST_OUTCOMES, REQUEST_RIGHTS, REQUEST_STATES } from './domain/requests';
import type { StoredDeadline } from './deadline-types';

export { governanceEthicsChannel, governanceEthicsReferral, governanceEthicsReporter } from './ethics/schema';

/** A column by its SQL name in a check constraint, unqualified, as Postgres reads it back. */
const column = (name: string) => sql`${sql.identifier(name)}`;

export const dataSubjectRequest = tenantTable('data_subject_request', {
  /** The protocol number given to the person (`2026/00001`). */
  protocol: text('protocol').notNull(),
  personId: idColumn('person_id').notNull(),
  /** The Legal Entity that received the request: the controller who answers it. */
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** Every Legal Entity the request spans, the receiving one first. */
  legalEntityIds: jsonb('legal_entity_ids').$type<readonly Id[]>().notNull(),
  right: enumColumn('request_right', REQUEST_RIGHTS).notNull(),
  channel: enumColumn('channel', REQUEST_CHANNELS).notNull(),
  /** The day the request was received: its deadline counts from here. */
  receivedOn: localDateColumn('received_on').notNull(),
  /** What the person asked for, in their words. */
  details: classified(text('details'), 'personal_identity'),
  state: enumColumn('state', REQUEST_STATES).notNull(),
  /** The legal deadline, the earliest of the Legal Entities'; null: none is known. */
  dueOn: localDateColumn('due_on'),
  /** How the deadline was found: rule, source, the datasets and calendars it used. */
  deadline: jsonb('deadline').$type<StoredDeadline | null>(),
  /** The last export gathered for the person (its id, as the access log names it). */
  exportId: idColumn('export_id'),
  exportedAt: instantColumn('exported_at'),
  outcome: enumColumn('outcome', REQUEST_OUTCOMES),
  /** The answer given to the person. */
  answer: classified(text('answer'), 'personal_identity'),
  closedAt: instantColumn('closed_at'),
  closedBy: classified(text('closed_by'), 'directory'),
  registeredAt: instantColumn('registered_at').notNull(),
  registeredBy: classified(text('registered_by').notNull(), 'directory'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('data_subject_request_protocol_unique').on(table.organizationId, table.protocol),
  index('data_subject_request_person_idx').on(table.organizationId, table.personId),
  index('data_subject_request_state_idx').on(table.organizationId, table.state, table.dueOn),
  check('data_subject_request_closed_check', sql`(${column('state')} = 'closed') = (${column('outcome')} is not null and ${column('closed_at')} is not null)`),
]);

export const consent = tenantTable('consent', {
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /**
   * The optional purpose: a code of the `governance.consent_purpose` Catalog, or a purpose an area
   * registered and owns (`recruiting.talent_pool`).
   */
  purpose: text('purpose').notNull(),
  /** How it was given; `acceptance` proves it by an Acceptance, `recorded_by_staff` by an evidence Document. */
  means: enumColumn('means', CONSENT_MEANS).notNull(),
  /** The Acceptance that proves the consent was given (documents kernel), when the means is `acceptance`. */
  acceptanceId: idColumn('acceptance_id'),
  /** The Document a member of staff recorded as evidence (a signed form, the message received), and its version. */
  evidenceDocumentId: idColumn('evidence_document_id'),
  evidenceVersionId: idColumn('evidence_version_id'),
  /** The Document version holding the exact text the Person agreed to. */
  textVersionId: idColumn('text_version_id'),
  /** Who gave it: the Person, or a guardian named below. */
  givenBy: enumColumn('given_by', CONSENT_GIVERS).notNull(),
  guardianName: classified(text('guardian_name'), 'personal_identity'),
  guardianRelation: classified(text('guardian_relation'), 'personal_identity'),
  /** When the person consented: as the Acceptance records it, or as the evidence shows. */
  givenAt: instantColumn('given_at').notNull(),
  /** The day the consent ends by itself; null: until withdrawn. */
  expiresOn: localDateColumn('expires_on'),
  /** When its expiry was recorded and told to the owning area. */
  expiredAt: instantColumn('expired_at'),
  recordedAt: instantColumn('recorded_at').notNull(),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
  withdrawnAt: instantColumn('withdrawn_at'),
  withdrawnBy: classified(text('withdrawn_by'), 'directory'),
  withdrawalReason: text('withdrawal_reason'),
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('consent_given_unique').on(table.organizationId, table.personId, table.legalEntityId, table.purpose).where(sql`${column('withdrawn_at')} is null and ${column('expired_at')} is null`),
  index('consent_person_idx').on(table.organizationId, table.personId),
  check('consent_withdrawn_check', sql`(${column('withdrawn_at')} is null) = (${column('withdrawn_by')} is null)`),
  check('consent_proof_check', sql`(${column('means')} <> 'acceptance' or ${column('acceptance_id')} is not null) and (${column('means')} <> 'recorded_by_staff' or (${column('evidence_document_id')} is not null and ${column('text_version_id')} is not null))`),
  check('consent_guardian_check', sql`(${column('given_by')} = 'guardian') = (${column('guardian_name')} is not null)`),
]);

export const incidentRecord = tenantTable('incident_record', {
  protocol: text('protocol').notNull(),
  /** The Legal Entities whose personal data was affected: the controllers who communicate. */
  legalEntityIds: jsonb('legal_entity_ids').$type<readonly Id[]>().notNull(),
  title: text('title').notNull(),
  /** What happened, without naming the people affected. */
  description: text('description'),
  detectedAt: instantColumn('detected_at').notNull(),
  /** The day the controller learned that personal data was affected: the deadlines count from here. */
  awareOn: localDateColumn('aware_on').notNull(),
  /** The Data Classes affected. */
  dataClasses: jsonb('data_classes').$type<readonly DataClass[]>().notNull(),
  /** How many people were affected, as far as known. */
  subjectsAffected: integer('subjects_affected'),
  state: enumColumn('state', INCIDENT_STATES).notNull(),
  /** Whether the incident may cause relevant risk or damage; null until assessed. */
  relevantRisk: boolean('relevant_risk'),
  /** The reasoning of the assessment, and the measures taken. */
  assessment: text('assessment'),
  assessedAt: instantColumn('assessed_at'),
  assessedBy: classified(text('assessed_by'), 'directory'),
  authorityNotifiedOn: localDateColumn('authority_notified_on'),
  subjectsNotifiedOn: localDateColumn('subjects_notified_on'),
  /** The communication deadlines and how they were found. */
  deadlines: jsonb('deadlines').$type<{ readonly authority: StoredDeadline | null; readonly subjects: StoredDeadline | null }>().notNull(),
  closedAt: instantColumn('closed_at'),
  closedBy: classified(text('closed_by'), 'directory'),
  recordedAt: instantColumn('recorded_at').notNull(),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('incident_record_protocol_unique').on(table.organizationId, table.protocol),
  index('incident_record_state_idx').on(table.organizationId, table.state),
  check('incident_record_assessed_check', sql`(${column('state')} = 'open') = (${column('relevant_risk')} is null)`),
]);
