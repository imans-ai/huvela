import { foreignKey, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';

export const libraryKinds = ['document', 'link', 'policy_reference'] as const;
export const libraryStates = ['draft', 'published', 'archived'] as const;
export interface LibraryVariant { readonly locale: string; readonly title: string; readonly summary: string }

export const intranetLibraryFolder = tenantTable('intranet_library_folder', {
  parentId: idColumn('parent_id'),
  audienceVersionId: idColumn('audience_version_id'),
  ...classified({ name: text('name').notNull() }, 'internal_content'),
  position: integer('position').notNull().default(0),
  version: integer('version').notNull().default(1),
}, table => [foreignKey({ name: 'intranet_library_folder_parent_id_fk', columns: [table.organizationId, table.parentId], foreignColumns: [table.organizationId, table.id] })]);

export const intranetLibraryItem = tenantTable('intranet_library_item', {
  folderId: idColumn('folder_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  audienceVersionId: idColumn('audience_version_id'),
  ...classified({ stewardPersonId: idColumn('steward_person_id') }, 'internal_content'),
  stewardUnitId: idColumn('steward_unit_id'),
  reviewBy: localDateColumn('review_by'),
  kind: enumColumn('kind', libraryKinds).notNull(),
  state: enumColumn('state', libraryStates).notNull().default('draft'),
  draftId: idColumn('draft_id'),
  currentId: idColumn('current_id'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [reference(table.folderId, intranetLibraryFolder), index('intranet_library_item_folder_idx').on(table.organizationId, table.folderId)]);

export const intranetLibraryRevision = tenantTable('intranet_library_revision', {
  itemId: idColumn('item_id').notNull(),
  number: integer('number').notNull(),
  documentId: idColumn('document_id'),
  documentVersionId: idColumn('document_version_id'),
  policyId: idColumn('policy_id'),
  policyDocumentId: idColumn('policy_document_id'),
  publishedAt: instantColumn('published_at'),
  ...classified({
    variants: jsonb('variants').$type<readonly LibraryVariant[]>().notNull(),
    searchText: text('search_text').notNull(),
    url: text('url'),
    altText: text('alt_text'),
    changeNote: text('change_note'),
  }, 'internal_content'),
}, (table, { reference }) => [reference(table.itemId, intranetLibraryItem), unique('intranet_library_revision_number_unique').on(table.organizationId, table.itemId, table.number)]);
