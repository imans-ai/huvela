/**
 * The `people_external_party` table, apart from the group's `schema.ts` so that the core group's
 * contract terms can reference it without an import cycle (the Classification Review in turn
 * references the relationship).
 *
 * A company, institution or natural person that takes part in an Employment Relationship without
 * being the Legal Entity: name, type, country, tax identifier (kind and value, validated by the
 * country's pack), roles and a contact. Referenced by the contract terms (the External Party, an
 * intern's supervisor); archived rather than deleted. A natural person's name, identifier and
 * contact are personal data (`employment`).
 */
import { index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, instantColumn, tenantTable } from '../../../../db/schema/columns';
import { EXTERNAL_PARTY_TYPES, type ExternalPartyRole } from './domain/parties';

export const peopleExternalParty = tenantTable('people_external_party', {
  type: enumColumn('type', EXTERNAL_PARTY_TYPES).notNull(),
  ...classified({
    name: text('name').notNull(),
    /** The pack's identifier kind (`cnpj`, `cpf`); `null` when none was given. */
    taxIdKind: text('tax_id_kind'),
    /** As the pack stores it: separators removed. */
    taxId: text('tax_id'),
    contactEmail: text('contact_email'),
    contactPhone: text('contact_phone'),
    /** Lower case, accents removed: search and the duplicate check. */
    searchName: text('search_name').notNull(),
  }, 'employment'),
  country: text('country').notNull(),
  roles: jsonb('roles').$type<readonly ExternalPartyRole[]>().notNull().default([]),
  archivedAt: instantColumn('archived_at'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('people_external_party_tax_id_unique').on(table.organizationId, table.country, table.taxIdKind, table.taxId),
  index('people_external_party_name_idx').on(table.organizationId, table.searchName),
]);
