/**
 * Tables of operation group `identity/personal-data` of the `people` area, in the `huvela` schema
 * (ADR 0013), prefixed `people_`. Re-exported by the area's `schema.ts`.
 *
 * The field groups of a Person beyond the civil identity and the identifiers, each with one Data
 * Class and one storage mode:
 *
 * - `people_contact`: personal e-mail and phones, a Timeline of the Person (`personal_identity`).
 * - `people_address`: residential and correspondence addresses, one Timeline per address type: the
 *   Timeline's subject is the Person's address slot of that type (`addressSlotId`), so the two
 *   types never overlap each other (`personal_identity`).
 * - `people_emergency_contact`: rows owned by the Person, replaced as a list and audited
 *   (`personal_identity`; the values are a third party's).
 * - `people_immigration`: dated rows (status, permit, validity) with the permit as a Document
 *   (`personal_identity`).
 * - `people_profile`: one row per Person, overwritten with audit: preferred name, pronouns, about,
 *   languages, links, the photo Document and the Directory publication choices (`directory`).
 * - `people_change_request`: every change of personal data, whether applied at once (a direct
 *   change, an HR edit with its reason) or asked for and decided. The proposed values carry the
 *   field group's Data Class: one of two columns is filled, never a mixed-class blob.
 *
 * Each storage group with pack fields keeps them in `pack_data`, keyed by pack code with the schema
 * version it was written with. Work contacts are on the relationship, never here; a payment account
 * belongs to payroll.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../../db/schema/columns';
import { type Id, deterministicId } from '../../../../kernel/ids';
import { timelineTable } from '../../../../kernel/timeline';
import { peoplePerson } from '../persons/schema';
import { FIELD_GROUPS, POLICIES } from './domain/policy';
import type { StoredPackData } from './domain/pack-data';
import { CHANGE_KINDS, REQUEST_STATES } from './domain/requests';
import { ADDRESS_TYPES, type AddressType, EMERGENCY_RELATIONS, IMMIGRATION_STATUSES, type Language, type ProfileLink, type Publication } from './vocabulary';

const column = (name: string) => sql.identifier(name);

/** The id of a Person's address Timeline of one type: the Timeline's subject. */
export const addressSlotId = (personId: Id, type: AddressType): Id => deterministicId('people.address', `${personId}:${type}`);

export const peopleContact = timelineTable('people_contact', {
  ...classified({
    personalEmail: text('personal_email'),
    personalPhone: text('personal_phone'),
    otherPhone: text('other_phone'),
    packData: jsonb('pack_data').$type<StoredPackData>().notNull().default({}),
  }, 'personal_identity'),
}, (table, { reference }) => [
  reference(table.subjectId, peoplePerson),
  index('people_contact_email_idx').on(table.organizationId, table.personalEmail),
]);

export const peopleAddress = timelineTable('people_address', {
  personId: idColumn('person_id').notNull(),
  addressType: enumColumn('address_type', ADDRESS_TYPES).notNull(),
  ...classified({
    line1: text('line1').notNull(),
    line2: text('line2'),
    district: text('district'),
    city: text('city').notNull(),
    region: text('region'),
    postalCode: text('postal_code'),
    /** ISO 3166-1 alpha-2. */
    country: text('country').notNull(),
    packData: jsonb('pack_data').$type<StoredPackData>().notNull().default({}),
  }, 'personal_identity'),
}, (table, { reference }) => [
  reference(table.personId, peoplePerson),
  check('people_address_country_check', sql`${column('country')} ~ '^[A-Z]{2}$'`),
  index('people_address_person_idx').on(table.organizationId, table.personId),
]);

export const peopleEmergencyContact = tenantTable('people_emergency_contact', {
  personId: idColumn('person_id').notNull(),
  /** The order the person gave: 1 is called first. */
  position: integer('position').notNull(),
  ...classified({
    name: text('name').notNull(),
    relation: enumColumn('relation', EMERGENCY_RELATIONS).notNull(),
    phone: text('phone').notNull(),
    otherPhone: text('other_phone'),
  }, 'personal_identity'),
}, (table, { reference }) => [
  reference(table.personId, peoplePerson),
  unique('people_emergency_contact_position_unique').on(table.organizationId, table.personId, table.position),
]);

export const peopleImmigration = tenantTable('people_immigration', {
  personId: idColumn('person_id').notNull(),
  ...classified({
    status: enumColumn('status', IMMIGRATION_STATUSES).notNull(),
    permitNumber: text('permit_number'),
    /** ISO 3166-1 alpha-2: the country the permit is for. */
    country: text('country').notNull(),
    validFrom: localDateColumn('valid_from').notNull(),
    /** The last day the permit is valid; `null`: no end. */
    validTo: localDateColumn('valid_to'),
  }, 'personal_identity'),
  /** The permit, a Document of the person (class `personal_identity`). */
  documentId: idColumn('document_id'),
  /** Set when a later row replaced this one (a renewal, a correction). */
  replacedAt: instantColumn('replaced_at'),
}, (table, { reference }) => [
  reference(table.personId, peoplePerson),
  check('people_immigration_country_check', sql`${column('country')} ~ '^[A-Z]{2}$'`),
  check('people_immigration_validity_check', sql`${column('valid_to')} is null or ${column('valid_to')} >= ${column('valid_from')}`),
  index('people_immigration_person_idx').on(table.organizationId, table.personId),
  index('people_immigration_valid_to_idx').on(table.organizationId, table.validTo),
]);

export const peopleProfile = tenantTable('people_profile', {
  personId: idColumn('person_id').notNull(),
  ...classified({
    preferredName: text('preferred_name'),
    pronouns: text('pronouns'),
    about: text('about'),
    languages: jsonb('languages').$type<Language[]>().notNull().default([]),
    links: jsonb('links').$type<ProfileLink[]>().notNull().default([]),
    /** The photo, a Document of the person; published once uploaded, removable, never a biometric template. */
    photoDocumentId: idColumn('photo_document_id'),
    /** The opt-in fields the person chose to publish; a field left out is not published. */
    publication: jsonb('publication').$type<Partial<Publication>>().notNull().default({}),
    packData: jsonb('pack_data').$type<StoredPackData>().notNull().default({}),
  }, 'directory'),
  /** Raised by every change, for the expected revision. */
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.personId, peoplePerson),
  unique('people_profile_person_unique').on(table.organizationId, table.personId),
]);

export const peopleChangeRequest = tenantTable('people_change_request', {
  personId: idColumn('person_id').notNull(),
  /** The relationship and Legal Entity the request is decided under (access and the Approval Case); `null` without one. */
  relationshipId: idColumn('relationship_id'),
  legalEntityId: idColumn('legal_entity_id'),
  fieldGroup: enumColumn('field_group', FIELD_GROUPS).notNull(),
  /** The policy that applied when it was made. */
  policy: enumColumn('policy', POLICIES).notNull(),
  kind: enumColumn('kind', CHANGE_KINDS).notNull(),
  effectiveDate: localDateColumn('effective_date').notNull(),
  /** The proposed values of a `personal_identity` group. */
  proposedIdentity: classified(jsonb('proposed_identity').$type<Record<string, unknown>>(), 'personal_identity'),
  /** The proposed values of a `directory` group. */
  proposedDirectory: classified(jsonb('proposed_directory').$type<Record<string, unknown>>(), 'directory'),
  /** The requester's note, or HR's reason for an edit. */
  note: classified(text('note'), 'personal_identity'),
  /** Documents given as evidence. */
  evidence: jsonb('evidence').$type<Id[]>().notNull().default([]),
  /** The revision of the field group the request was made against. */
  expectedRevision: text('expected_revision').notNull(),
  requesterUserId: text('requester_user_id'),
  requesterPersonId: idColumn('requester_person_id'),
  /** Whether the person changed their own data (a direct change or a request) or someone else did (an HR edit). */
  bySelf: boolean('by_self').notNull(),
  state: enumColumn('state', REQUEST_STATES).notNull(),
  approvalCaseId: idColumn('approval_case_id'),
  /** The decider's comment: why it was returned or refused. */
  decisionComment: classified(text('decision_comment'), 'personal_identity'),
  /** The kind the decider recorded when it differs from the requested one. */
  reclassifiedFrom: enumColumn('reclassified_from', CHANGE_KINDS),
  submittedAt: instantColumn('submitted_at'),
  decidedAt: instantColumn('decided_at'),
  appliedAt: instantColumn('applied_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.personId, peoplePerson),
  check('people_change_request_one_payload_check', sql`${column('proposed_identity')} is null or ${column('proposed_directory')} is null`),
  index('people_change_request_person_idx').on(table.organizationId, table.personId, table.createdAt),
  index('people_change_request_state_idx').on(table.organizationId, table.state),
]);
