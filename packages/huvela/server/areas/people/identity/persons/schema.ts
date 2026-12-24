/**
 * Tables of operation group `identity/persons` of the `people` area, in the `huvela` schema (ADR
 * 0013), prefixed `people_`. Re-exported by the area's `schema.ts`.
 *
 * - `people_person`: a human the Organization holds an identity for (ADR 0014 item 1). No type and
 *   no status: roles are derived from related records. The optional Person Code survives a rehire;
 *   `merged_into_id` is set by a merge.
 * - `people_person_identifier`: one row per scheme, issuing country and normalised value. The value
 *   is stored in clear (filings need it) and classified, so the access projection removes it from
 *   readers without `personal_identity`. A unique scheme is unique per Organization through a
 *   partial unique index, verified or not; a correction keeps the wrong row, marked corrected.
 * - `people_civil_identity`: the civil identity as a Timeline, with the pack fields in `pack_data`
 *   keyed by pack code and schema version, and the derived names a list sorts and searches on
 *   (short, formal, sort, search text), which never contain a civil name hidden by a social name.
 * - `people_setting`: the `people` area's Organization settings, one row per typed key declared by
 *   the operation group that owns it.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../../db/schema/columns';
import { timelineTable } from '../../../../kernel/timeline';

const column = (name: string) => sql.identifier(name);

/** Sex as in civil documents; gender identity is a protected record of its own. */
export const SEX_IN_DOCUMENTS = ['female', 'male', 'unspecified'] as const;
export type SexInDocuments = (typeof SEX_IN_DOCUMENTS)[number];

/** Where an identifier came from. */
export const IDENTIFIER_SOURCES = ['hr', 'self', 'document', 'import', 'registry'] as const;
export type IdentifierSource = (typeof IDENTIFIER_SOURCES)[number];

/** The pack fields of a field group: per pack code, the schema version written and the values. */
export type PackDataByPack = Readonly<Record<string, { readonly version: number; readonly data: Readonly<Record<string, unknown>> }>>;

export const peoplePerson = tenantTable('people_person', {
  /** The optional human-facing number of the Person, never the Registration Number. */
  personCode: text('person_code'),
  /** The surviving Person, once a merge absorbed this one. */
  mergedIntoId: idColumn('merged_into_id'),
  /** Raised by every change to the Person or its civil identity, for `If-Match`. */
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('people_person_code_unique').on(table.organizationId, table.personCode).where(sql`${column('person_code')} is not null`),
]);

export const peoplePersonIdentifier = tenantTable('people_person_identifier', {
  personId: idColumn('person_id').notNull(),
  /** The pack's scheme code (`cpf`, `tax_id`). */
  scheme: text('scheme').notNull(),
  /** ISO 3166-1 alpha-2: the country that issued it, whose pack validates it. */
  issuingCountry: text('issuing_country').notNull(),
  /** The pack that validated it. */
  pack: text('pack').notNull(),
  /** Normalised by the pack's scheme. */
  value: classified(text('value').notNull(), 'personal_identity'),
  /** Whether the scheme was unique when the row was written: the partial unique index reads it. */
  uniqueInOrganization: boolean('unique_in_organization').notNull(),
  validFrom: localDateColumn('valid_from'),
  /** The last day it is valid; `null`: no end. */
  validTo: localDateColumn('valid_to'),
  verifiedAt: instantColumn('verified_at'),
  source: enumColumn('source', IDENTIFIER_SOURCES).notNull(),
  /** Set when the value was found to be wrong and replaced by `replaced_by_id`. */
  correctedAt: instantColumn('corrected_at'),
  replacedById: idColumn('replaced_by_id'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.personId, peoplePerson),
  check('people_person_identifier_country_check', sql`${column('issuing_country')} ~ '^[A-Z]{2}$'`),
  check('people_person_identifier_validity_check', sql`${column('valid_to')} is null or ${column('valid_from')} is null or ${column('valid_to')} >= ${column('valid_from')}`),
  uniqueIndex('people_person_identifier_unique_value')
    .on(table.organizationId, table.scheme, table.issuingCountry, table.value)
    .where(sql`${column('unique_in_organization')} and ${column('corrected_at')} is null`),
  uniqueIndex('people_person_identifier_person_value')
    .on(table.organizationId, table.personId, table.scheme, table.issuingCountry, table.value)
    .where(sql`${column('corrected_at')} is null`),
  index('people_person_identifier_person_idx').on(table.organizationId, table.personId),
]);

export const peopleCivilIdentity = timelineTable('people_civil_identity', {
  ...classified({
    legalName: text('legal_name').notNull(),
    givenNames: text('given_names'),
    familyNames: text('family_names'),
    socialName: text('social_name'),
    socialGivenNames: text('social_given_names'),
    socialFamilyNames: text('social_family_names'),
    sex: enumColumn('sex', SEX_IN_DOCUMENTS),
    /** A code of the `people.marital_status` Catalog Kind. */
    maritalStatus: text('marital_status'),
    /** ISO 3166-1 alpha-2 codes. */
    nationalities: jsonb('nationalities').$type<string[]>().notNull().default([]),
    /** A code of the `people.education_level` Catalog Kind. */
    educationLevel: text('education_level'),
    birthDate: localDateColumn('birth_date'),
    birthPlace: text('birth_place'),
    birthCountry: text('birth_country'),
    parentNames: jsonb('parent_names').$type<string[]>().notNull().default([]),
    packData: jsonb('pack_data').$type<PackDataByPack>().notNull().default({}),
  }, 'personal_identity'),
  ...classified({
    shortName: text('short_name').notNull(),
    formalName: text('formal_name').notNull(),
    sortName: text('sort_name').notNull(),
    searchText: text('search_text').notNull(),
  }, 'directory'),
}, (table, { reference }) => [
  reference(table.subjectId, peoplePerson),
  index('people_civil_identity_birth_idx').on(table.organizationId, table.birthDate),
]);

export const peopleSetting = tenantTable('people_setting', {
  /** `<group>.<name>`, declared by the owning operation group (`definePeopleSetting`). */
  key: text('key').notNull(),
  value: jsonb('value').$type<unknown>().notNull(),
  version: integer('version').notNull().default(1),
}, table => [
  unique('people_setting_key_unique').on(table.organizationId, table.key),
]);
