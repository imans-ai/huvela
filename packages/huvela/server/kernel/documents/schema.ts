/**
 * Tables of the `documents` kernel module, in the `huvela` schema (ADR 0013). Re-exported by
 * `server/db/schema/index.ts`. Only the module reads or writes them.
 *
 * - `document`: a file Huvela keeps about a subject: its type (a Catalog item), whom it is about
 *   (Person, relationship, Legal Entity, and optionally another record), its Data Class, retention
 *   rule and expiry, and the issued version in force. Its title holds personal data of its class.
 * - `document_version`: one file of a Document: its opaque storage key (never shown), content hash,
 *   media type read from the content, size, name, origin, the version it supersedes and why. A row
 *   that is no longer a draft is immutable (a trigger refuses the change): an issued version is
 *   Evidence and its hash is in the Evidence Chain.
 * - `document_request`: a Document of a type asked of a Person by a due date the calendar computed,
 *   with the rule and dataset versions it was computed from, its state, the version submitted for
 *   it and the Task it may be the evidence of.
 *
 * Acceptance, templates and policies:
 *
 * - `acceptance_request`: one Person asked to accept one issued version at a level, with the hash
 *   of the bytes they will be shown, the agreed value when the agreement carries one, and what asked
 *   (a Policy Document, or another record). Pending until accepted, superseded or withdrawn.
 * - `acceptance`: the Evidence that the Person accepted it: what was shown (version and content
 *   hash), the statement, the agreed value, when (UTC), in which locale, how they were
 *   authenticated, a hash of the address and the user agent, and the hash of all of it in the
 *   Evidence Chain. Immutable (`make_immutable`).
 * - `document_template` and `document_template_version`: text with registered Merge Fields; a
 *   published version is immutable.
 * - `document_generation`: what a generated version was made from: the template version, the
 *   renderer version and the input snapshot. Immutable.
 * - `document_policy` and `document_policy_member`: a Policy Document (its Document, Legal Entity
 *   and level) and its member list, one row per Person.
 *
 * Acceptances on behalf, ceremonies and Required Signers:
 *
 * - `acceptance_on_behalf`: what someone recorded on a Person's behalf (or an external signer's)
 *   from paper: signed, refused or unable, the scanned copy, the date on it, the witnesses and a
 *   note, who recorded it, and its hash in the Evidence Chain. Immutable. A signed one also has its
 *   `acceptance` row, which points to it.
 * - `acceptance` gains the ceremony (`bundle_id`, `ceremony_hash`) and the paper record it came from.
 * - `document_signer`: one signer a version requires, a Person (through their Acceptance Request)
 *   or an external party named on the paper. Immutable; its state is read from the request, the
 *   Acceptance and the paper record.
 *
 * Write-only uploads and the clinical review: `document_version` gains
 * `write_only`; `document` gains its clinical review state, who reviewed it and when.
 *
 * Renditions and the policy member list:
 *
 * - `document_rendition`: a `display` or `thumb` image stored with one version, beside its original
 *   (its opaque storage key, hash, media type and size). Immutable: it is part of its version.
 * - `document_policy` gains where its member list comes from (`list`, or an Audience version, kept
 *   as opaque ids of the `audience` module); `document_policy_member` gains the Audience version a
 *   member was stored from at a publication.
 */
import { boolean, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { DATA_CLASSES, type DataClass, classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../db/schema/columns';
import type { DeadlineRule } from '../calendar';
import type { DatasetPin } from '../country';
import type { SubjectKind } from '../ids';
import { ACCEPTANCE_LEVELS, ACCEPTANCE_REQUEST_STATES, AUTHENTICATION_METHODS, ON_BEHALF_OUTCOMES } from './domain/acceptance';
import { CLINICAL_REVIEW_STATES } from './domain/clinical';
import { DOCUMENT_STATES, REQUEST_STATES, VERSION_ORIGINS, VERSION_STATES } from './domain/lifecycle';
import { POLICY_MEMBER_SOURCES } from './domain/members';
import { DERIVED_RENDITIONS } from './domain/renditions';

export const document = tenantTable('document', {
  /** The Catalog item code of kind `documents.document_type`. */
  typeCode: text('type_code').notNull(),
  personId: idColumn('person_id'),
  employmentRelationshipId: idColumn('employment_relationship_id'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** Another record the Document belongs to (a dependant, a Movement), when it is not just the Person's. */
  subjectKind: text('subject_kind').$type<SubjectKind>(),
  subjectId: idColumn('subject_id'),
  /** Classes: the row's own `data_class`; reads project it by that class. */
  title: classified(text('title'), ...DATA_CLASSES),
  dataClass: enumColumn('data_class', DATA_CLASSES).$type<DataClass>().notNull(),
  /** Code of the retention rule the disposal path applies. */
  retentionRule: text('retention_rule').notNull(),
  expiresOn: localDateColumn('expires_on'),
  state: enumColumn('state', DOCUMENT_STATES).notNull(),
  /** The issued version in force. */
  currentVersionId: idColumn('current_version_id'),
  /** How many versions were stored: the next one is numbered after it. */
  versionCount: integer('version_count').notNull().default(0),
  createdBy: text('created_by').notNull(),
  /**
   * The clinical review of an uploaded file: `pending` until a staff member confirms it has no
   * clinical content or flags it, which raised `data_class` to `health_clinical`.
   */
  clinicalReview: enumColumn('clinical_review', CLINICAL_REVIEW_STATES),
  clinicalReviewedBy: text('clinical_reviewed_by'),
  clinicalReviewedAt: instantColumn('clinical_reviewed_at'),
  version: integer('version').notNull().default(1),
}, table => [
  index('document_person_idx').on(table.organizationId, table.personId),
  index('document_subject_idx').on(table.organizationId, table.subjectKind, table.subjectId),
  index('document_expires_idx').on(table.organizationId, table.expiresOn),
]);

export const documentVersion = tenantTable('document_version', {
  documentId: idColumn('document_id').notNull(),
  number: integer('number').notNull(),
  state: enumColumn('state', VERSION_STATES).notNull(),
  origin: enumColumn('origin', VERSION_ORIGINS).notNull(),
  /** The object's key in the Host's private storage. Never leaves the module. */
  storageKey: text('storage_key').notNull(),
  /** SHA-256 (lowercase hex) of exactly the stored bytes. */
  sha256: text('sha256').notNull(),
  /** Read from the content for an upload; declared by Huvela for what it generates. */
  mediaType: text('media_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  /** The name a download carries. Classes: the Document's. */
  fileName: classified(text('file_name').notNull(), ...DATA_CLASSES),
  /** The issued version this one replaces (a version of the same Document). */
  supersedesId: idColumn('supersedes_id'),
  /** Why it replaces it. Classes: the Document's. */
  reason: classified(text('reason'), ...DATA_CLASSES),
  storedBy: text('stored_by').notNull(),
  /** Uploaded write-only: whoever stored it is never served its content. */
  writeOnly: boolean('write_only').notNull().default(false),
  issuedAt: instantColumn('issued_at'),
  issuedBy: text('issued_by'),
  /** Its place in the Evidence Chain once issued. */
  evidenceSequence: integer('evidence_sequence'),
  rejectedAt: instantColumn('rejected_at'),
  rejectedBy: text('rejected_by'),
  /** Why a reviewer rejected the draft. Classes: the Document's. */
  rejectionReason: classified(text('rejection_reason'), ...DATA_CLASSES),
}, (table, { reference }) => [
  reference(table.documentId, document),
  unique('document_version_number_unique').on(table.organizationId, table.documentId, table.number),
]);

export const documentRendition = tenantTable('document_rendition', {
  documentId: idColumn('document_id').notNull(),
  versionId: idColumn('version_id').notNull(),
  /** `display` or `thumb`; the version's own file is the `original`. */
  name: enumColumn('name', DERIVED_RENDITIONS).notNull(),
  /** The object's key in the Host's private storage. Never leaves the module. */
  storageKey: text('storage_key').notNull(),
  /** SHA-256 (lowercase hex) of exactly the stored bytes. */
  sha256: text('sha256').notNull(),
  mediaType: text('media_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
}, (table, { reference }) => [
  reference(table.documentId, document),
  reference(table.versionId, documentVersion),
  unique('document_rendition_name_unique').on(table.organizationId, table.versionId, table.name),
]);

export const documentRequest = tenantTable('document_request', {
  typeCode: text('type_code').notNull(),
  personId: idColumn('person_id').notNull(),
  employmentRelationshipId: idColumn('employment_relationship_id'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The class of the Document asked for. */
  dataClass: enumColumn('data_class', DATA_CLASSES).$type<DataClass>().notNull(),
  dueOn: localDateColumn('due_on').notNull(),
  /** The calendar rule and anchor the due date was computed from, and the dataset versions used. */
  dueRule: jsonb('due_rule').$type<DeadlineRule>().notNull(),
  dueAnchor: localDateColumn('due_anchor').notNull(),
  dueVersions: jsonb('due_versions').$type<readonly DatasetPin[]>().notNull(),
  state: enumColumn('state', REQUEST_STATES).notNull(),
  documentId: idColumn('document_id'),
  /** The version stored for it: a draft awaiting review, or the issued one that fulfilled it. */
  versionId: idColumn('version_id'),
  /** The Task this request is the evidence of, when one waits on it. */
  taskId: idColumn('task_id'),
  requestedBy: text('requested_by').notNull(),
  closedAt: instantColumn('closed_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.documentId, document),
  reference(table.versionId, documentVersion),
  index('document_request_person_idx').on(table.organizationId, table.personId, table.state),
]);

export const documentTemplate = tenantTable('document_template', {
  /** The Organization's code for the template, unique. */
  code: text('code').notNull(),
  name: text('name').notNull(),
  /** The document-type Catalog code a generated Document gets. */
  typeCode: text('type_code').notNull(),
  /** The Data Class of what it generates. */
  dataClass: enumColumn('data_class', DATA_CLASSES).$type<DataClass>().notNull(),
  /** The published version generation uses. */
  currentVersionId: idColumn('current_version_id'),
  versionCount: integer('version_count').notNull().default(0),
  createdBy: text('created_by').notNull(),
  version: integer('version').notNull().default(1),
}, table => [
  unique('document_template_code_unique').on(table.organizationId, table.code),
]);

export const documentTemplateVersion = tenantTable('document_template_version', {
  templateId: idColumn('template_id').notNull(),
  number: integer('number').notNull(),
  /** The title of a Document generated from it. */
  title: text('title').notNull(),
  /** Plain text with Merge Fields written `{{ key }}`. */
  body: text('body').notNull(),
  /** The registered Merge Fields the body names, in order of first use. */
  fields: jsonb('fields').$type<readonly string[]>().notNull(),
  /** SHA-256 of the body. */
  bodyHash: text('body_hash').notNull(),
  publishedBy: text('published_by').notNull(),
  publishedAt: instantColumn('published_at').notNull(),
}, (table, { reference }) => [
  reference(table.templateId, documentTemplate),
  unique('document_template_version_number_unique').on(table.organizationId, table.templateId, table.number),
]);

export const documentGeneration = tenantTable('document_generation', {
  documentId: idColumn('document_id').notNull(),
  versionId: idColumn('version_id').notNull(),
  templateVersionId: idColumn('template_version_id').notNull(),
  rendererVersion: text('renderer_version').notNull(),
  /** The value of every Merge Field the body named. Classes: the generated Document's. */
  inputSnapshot: classified(jsonb('input_snapshot').$type<Readonly<Record<string, string>>>().notNull(), ...DATA_CLASSES),
}, (table, { reference }) => [
  reference(table.documentId, document),
  reference(table.versionId, documentVersion),
  reference(table.templateVersionId, documentTemplateVersion),
  unique('document_generation_version_unique').on(table.organizationId, table.versionId),
]);

export const documentPolicy = tenantTable('document_policy', {
  /** The Document whose versions are the policy's text. */
  documentId: idColumn('document_id').notNull(),
  /** The Legal Entity that publishes it (its Document's). */
  legalEntityId: idColumn('legal_entity_id').notNull(),
  title: text('title').notNull(),
  /** The level asked of the members, before any raise by the pack. */
  level: enumColumn('level', ACCEPTANCE_LEVELS).notNull(),
  /** `list`: members added by hand; `audience`: members stored from an Audience version at each publication. */
  memberSource: enumColumn('member_source', POLICY_MEMBER_SOURCES).notNull().default('list'),
  /** The Audience and the version members are taken from (opaque ids of the `audience` module). */
  audienceId: idColumn('audience_id'),
  audienceVersionId: idColumn('audience_version_id'),
  createdBy: text('created_by').notNull(),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.documentId, document),
  unique('document_policy_document_unique').on(table.organizationId, table.documentId),
]);

export const documentPolicyMember = tenantTable('document_policy_member', {
  policyId: idColumn('policy_id').notNull(),
  personId: idColumn('person_id').notNull(),
  employmentRelationshipId: idColumn('employment_relationship_id'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The Audience version the member was stored from at a publication; `null` when added by hand. */
  audienceVersionId: idColumn('audience_version_id'),
  addedBy: text('added_by').notNull(),
}, (table, { reference }) => [
  reference(table.policyId, documentPolicy),
  unique('document_policy_member_unique').on(table.organizationId, table.policyId, table.personId),
]);

export const acceptanceRequest = tenantTable('acceptance_request', {
  documentId: idColumn('document_id').notNull(),
  /** The issued version to accept. */
  versionId: idColumn('version_id').notNull(),
  personId: idColumn('person_id').notNull(),
  employmentRelationshipId: idColumn('employment_relationship_id'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The class of the Document. */
  dataClass: enumColumn('data_class', DATA_CLASSES).$type<DataClass>().notNull(),
  level: enumColumn('level', ACCEPTANCE_LEVELS).notNull(),
  /** SHA-256 of the version's bytes: what the Person will be shown. */
  contentHash: text('content_hash').notNull(),
  /** What the Person agrees to, when the agreement carries a value. Classes: the Document's. */
  agreedValue: classified(text('agreed_value'), ...DATA_CLASSES),
  /** The Policy Document that asked, when one did. */
  policyId: idColumn('policy_id'),
  /** Another record that asked (a Task, an agreement), when one did. */
  subjectKind: text('subject_kind').$type<SubjectKind>(),
  subjectId: idColumn('subject_id'),
  /** The Signature Provider collecting a qualified signature, and its reference. */
  providerKey: text('provider_key'),
  providerReference: text('provider_reference'),
  state: enumColumn('state', ACCEPTANCE_REQUEST_STATES).notNull(),
  requestedBy: text('requested_by').notNull(),
  closedAt: instantColumn('closed_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.documentId, document),
  reference(table.versionId, documentVersion),
  reference(table.policyId, documentPolicy),
  index('acceptance_request_person_idx').on(table.organizationId, table.personId, table.state),
  index('acceptance_request_policy_idx').on(table.organizationId, table.policyId),
]);

export const documentSigner = tenantTable('document_signer', {
  documentId: idColumn('document_id').notNull(),
  /** The version that must be signed. */
  versionId: idColumn('version_id').notNull(),
  /** Its place among the version's signers, from 1. */
  position: integer('position').notNull(),
  /** A code the requiring module names (`worker`, `technical_responsible`, `school`). */
  role: text('role').notNull(),
  /** The Person who signs, or `null` for an external party, who signs only on paper. */
  personId: idColumn('person_id'),
  employmentRelationshipId: idColumn('employment_relationship_id'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The external party's name as it appears on the paper. Classes: the Document's. */
  externalName: classified(text('external_name'), ...DATA_CLASSES),
  /** The class of the Document. */
  dataClass: enumColumn('data_class', DATA_CLASSES).$type<DataClass>().notNull(),
  /** The Acceptance Request a Person signer answers. */
  requestId: idColumn('request_id'),
  requiredBy: text('required_by').notNull(),
}, (table, { reference }) => [
  reference(table.documentId, document),
  reference(table.versionId, documentVersion),
  reference(table.requestId, acceptanceRequest),
  unique('document_signer_position_unique').on(table.organizationId, table.versionId, table.position),
  index('document_signer_request_idx').on(table.organizationId, table.requestId),
]);

export const acceptanceOnBehalf = tenantTable('acceptance_on_behalf', {
  /** The Acceptance Request it answers, or `null` when it records an external signer. */
  requestId: idColumn('request_id'),
  signerId: idColumn('signer_id'),
  documentId: idColumn('document_id').notNull(),
  versionId: idColumn('version_id').notNull(),
  /** The Person it is about; `null` for an external signer. */
  personId: idColumn('person_id'),
  employmentRelationshipId: idColumn('employment_relationship_id'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  dataClass: enumColumn('data_class', DATA_CLASSES).$type<DataClass>().notNull(),
  outcome: enumColumn('outcome', ON_BEHALF_OUTCOMES).notNull(),
  /** The scanned, hand-signed copy: a Document of its own, its version and the hash of its bytes. */
  signedDocumentId: idColumn('signed_document_id'),
  signedVersionId: idColumn('signed_version_id'),
  signedHash: text('signed_hash'),
  /** The date on the paper. */
  signedOn: localDateColumn('signed_on').notNull(),
  /** Who saw it, as named by the recorder. Classes: the Document's. */
  witnesses: classified(jsonb('witnesses').$type<readonly string[]>().notNull(), ...DATA_CLASSES),
  /** What happened, for a refusal or an inability. Classes: the Document's. */
  note: classified(text('note'), ...DATA_CLASSES),
  /** Who recorded it (the Host User or principal of the session), and their Person when linked. */
  recordedBy: text('recorded_by').notNull(),
  recordedByPersonId: idColumn('recorded_by_person_id'),
  recordedAt: instantColumn('recorded_at').notNull(),
  /** The ceremony that recorded it with other requests on one signed copy. */
  bundleId: idColumn('bundle_id'),
  evidenceHash: text('evidence_hash').notNull(),
  evidenceSequence: integer('evidence_sequence').notNull(),
}, (table, { reference }) => [
  reference(table.requestId, acceptanceRequest),
  reference(table.signerId, documentSigner),
  reference(table.documentId, document),
  reference(table.versionId, documentVersion),
  reference(table.signedDocumentId, document),
  reference(table.signedVersionId, documentVersion),
  unique('acceptance_on_behalf_request_unique').on(table.organizationId, table.requestId),
  unique('acceptance_on_behalf_signer_unique').on(table.organizationId, table.signerId),
  index('acceptance_on_behalf_person_idx').on(table.organizationId, table.personId),
]);

export const acceptance = tenantTable('acceptance', {
  requestId: idColumn('request_id').notNull(),
  documentId: idColumn('document_id').notNull(),
  versionId: idColumn('version_id').notNull(),
  personId: idColumn('person_id').notNull(),
  employmentRelationshipId: idColumn('employment_relationship_id'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  dataClass: enumColumn('data_class', DATA_CLASSES).$type<DataClass>().notNull(),
  level: enumColumn('level', ACCEPTANCE_LEVELS).notNull(),
  /** SHA-256 of exactly the bytes shown. */
  contentHash: text('content_hash').notNull(),
  /** The exact statement accepted. Classes: the Document's (it may name the agreed value). */
  statement: classified(text('statement').notNull(), ...DATA_CLASSES),
  agreedValue: classified(text('agreed_value'), ...DATA_CLASSES),
  locale: text('locale').notNull(),
  acceptedAt: instantColumn('accepted_at').notNull(),
  authenticationMethod: enumColumn('authentication_method', AUTHENTICATION_METHODS).notNull(),
  /** The Host User whose session accepted. */
  hostUserId: text('host_user_id').notNull(),
  /** SHA-256 of the address the request came from, salted with the Organization. Classes: the Document's. */
  addressHash: classified(text('address_hash'), ...DATA_CLASSES),
  userAgent: classified(text('user_agent'), ...DATA_CLASSES),
  /** SHA-256 of the canonical record: what the Evidence Chain holds. */
  evidenceHash: text('evidence_hash').notNull(),
  evidenceSequence: integer('evidence_sequence').notNull(),
  /** The ceremony that completed it with other requests of the same Person, and its hash. */
  bundleId: idColumn('bundle_id'),
  ceremonyHash: text('ceremony_hash'),
  /** The record of the hand-signed copy it was recorded from. */
  onBehalfId: idColumn('on_behalf_id'),
  /** The kiosk at which the Person presented their Worker PIN (`kiosk_pin`): an opaque id of the `devices` module. */
  deviceId: idColumn('device_id'),
}, (table, { reference }) => [
  reference(table.requestId, acceptanceRequest),
  reference(table.documentId, document),
  reference(table.versionId, documentVersion),
  reference(table.onBehalfId, acceptanceOnBehalf),
  unique('acceptance_request_id_unique').on(table.organizationId, table.requestId),
  index('acceptance_person_idx').on(table.organizationId, table.personId),
  index('acceptance_bundle_idx').on(table.organizationId, table.bundleId),
]);
