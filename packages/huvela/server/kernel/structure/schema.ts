/**
 * Tables of the `structure` kernel module, in the `huvela` schema (ADR 0004, ADR 0013). Re-exported
 * by `server/db/schema/index.ts`. Only this module reads or writes them.
 *
 * - `legal_entity`: the employer. Its natural key is the country and the tax identifier.
 * - `establishment`: a registered unit of one Legal Entity. Its natural key is the Legal Entity and
 *   the registration number; what changes over time (name, address, jurisdiction, time zone, pack
 *   data) is the Timeline `establishment_attributes`.
 * - `work_location`: where work physically happens, remote included; optional.
 *
 * Tax and registration identifiers are text (the CNPJ becomes alphanumeric), validated by the
 * Country Pack. Anything only one country needs is `pack_data`, an opaque value its pack
 * validates, never a column. Management structure (units, reporting lines) is not here.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable, timeZoneColumn } from '../../db/schema/columns';
import { timelineTable } from '../timeline';

/** What kind of place a Work Location is. */
export const WORK_LOCATION_KINDS = ['office', 'plant', 'warehouse', 'store', 'site', 'remote'] as const;
export type WorkLocationKind = (typeof WORK_LOCATION_KINDS)[number];

/** A postal address. Its country, subdivision and municipality are the record's jurisdiction columns. */
export interface Address {
  readonly street: string;
  readonly number: string | null;
  readonly complement: string | null;
  readonly district: string | null;
  readonly city: string;
  readonly postalCode: string | null;
}

/** Pack data: an object only the Country Pack serving the country reads and validates. */
export type PackData = Readonly<Record<string, unknown>>;

const column = (name: string) => sql`${sql.identifier(name)}`;
const countryCheck = (name: string) => sql`${column(name)} ~ '^[A-Z]{2}$'`;

export const legalEntity = tenantTable('legal_entity', {
  /** ISO 3166-1 alpha-2; chooses the Country Pack. */
  country: text('country').notNull(),
  /** The pack's code of the identifier kind (`cnpj`, `cpf`, `tax_id`). */
  taxIdKind: text('tax_id_kind').notNull(),
  /** As the pack normalises it: separators removed, letters uppercased. Text, never a number. */
  taxId: classified(text('tax_id').notNull(), 'personal_identity'),
  /** An employer may be a natural person, so its name is personal data too. */
  legalName: classified(text('legal_name').notNull(), 'personal_identity'),
  tradeName: text('trade_name'),
  /** ISO 4217. */
  currency: text('currency').notNull(),
  /** The default time zone of the employer, used where no Establishment or Work Location gives one. */
  timeZone: timeZoneColumn('time_zone').notNull(),
  packData: jsonb('pack_data').$type<PackData>().notNull().default({}),
  /** First day the Legal Entity is no longer in use; null while it is. */
  deactivatedOn: localDateColumn('deactivated_on'),
  version: integer('version').notNull().default(1),
}, table => [
  check('legal_entity_country_check', countryCheck('country')),
  check('legal_entity_currency_check', sql`${column('currency')} ~ '^[A-Z]{3}$'`),
  unique('legal_entity_tax_id_unique').on(table.organizationId, table.country, table.taxId),
]);

export const establishment = tenantTable('establishment', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The pack's code of the registration kind (`cnpj`, `caepf`, `cno`, `tax_id`). */
  registrationKind: text('registration_kind').notNull(),
  /** Unique within the Legal Entity; may be a natural person's (a CAEPF), so personal data. */
  registrationNumber: classified(text('registration_number').notNull(), 'personal_identity'),
  headOffice: boolean('head_office').notNull().default(false),
  /** First day the Establishment exists: where its attributes start. */
  openedOn: localDateColumn('opened_on').notNull(),
  deactivatedOn: localDateColumn('deactivated_on'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.legalEntityId, legalEntity),
  unique('establishment_registration_unique').on(table.organizationId, table.legalEntityId, table.registrationNumber),
  index('establishment_legal_entity_idx').on(table.organizationId, table.legalEntityId),
]);

/** The attributes of an Establishment that change over time, as a Timeline (ADR 0006). */
export const establishmentAttributes = timelineTable('establishment_attributes', {
  name: text('name').notNull(),
  address: classified(jsonb('address').$type<Address>(), 'personal_identity'),
  subdivision: text('subdivision'),
  municipalityCode: text('municipality_code'),
  timeZone: timeZoneColumn('time_zone').notNull(),
  packData: jsonb('pack_data').$type<PackData>().notNull().default({}),
}, (table, { reference }) => [reference(table.subjectId, establishment)]);

export const workLocation = tenantTable('work_location', {
  /** The Establishment the place belongs to, if any (a remote arrangement may have none). */
  establishmentId: idColumn('establishment_id'),
  kind: enumColumn('kind', WORK_LOCATION_KINDS).notNull(),
  name: text('name').notNull(),
  address: classified(jsonb('address').$type<Address>(), 'personal_identity'),
  /** The jurisdiction of the place, when it has one of its own. */
  country: text('country'),
  subdivision: text('subdivision'),
  municipalityCode: text('municipality_code'),
  /** Null: the Establishment's (or the Legal Entity's) zone applies. */
  timeZone: timeZoneColumn('time_zone'),
  deactivatedOn: localDateColumn('deactivated_on'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.establishmentId, establishment),
  check('work_location_country_check', sql`${column('country')} is null or ${countryCheck('country')}`),
  index('work_location_establishment_idx').on(table.organizationId, table.establishmentId),
]);
