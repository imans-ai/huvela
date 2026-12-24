/**
 * Tables of the `catalog` kernel module, in the `huvela` schema (ADR 0013). Re-exported by
 * `server/db/schema/index.ts`. Only this module reads or writes them.
 *
 * - `catalog_item`: the Organization Items of every Catalog Kind. Official Items are not stored:
 *   they are read from the packs' Statutory Datasets on the date asked. An item added by a reference
 *   default carries its system label as a copy key; labels the Organization writes are stored per
 *   data locale and win over it. The Official Mapping is the pack, the official code and the table
 *   version it was made against. Items are never deleted: deactivating sets `active_until`.
 */
import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { localDateColumn, tenantTable } from '../../db/schema/columns';

export const catalogItem = tenantTable('catalog_item', {
  /** The Catalog Kind's key (`people.movement_reason`). */
  kind: text('kind').notNull(),
  /** The Organization's code, unique per kind; never an official code of the kind. */
  code: text('code').notNull(),
  /** The system label of an item a reference default added (an i18n key). */
  labelKey: text('label_key'),
  /** Labels the Organization wrote, by data locale. */
  labels: jsonb('labels').$type<Record<string, string>>().notNull().default({}),
  /** The Official Mapping: the pack whose Official Item this item stands for. */
  officialPack: text('official_pack'),
  officialCode: text('official_code'),
  /** The table (dataset) version the mapping was made against. */
  officialVersion: text('official_version'),
  activeFrom: localDateColumn('active_from').notNull(),
  /** The first day the item is no longer offered; null while it has no end. */
  activeUntil: localDateColumn('active_until'),
  /** Raised by every change, for `If-Match`. */
  version: integer('version').notNull().default(1),
}, table => [
  unique('catalog_item_code_unique').on(table.organizationId, table.kind, table.code),
  index('catalog_item_kind_idx').on(table.organizationId, table.kind),
  check('catalog_item_mapping_whole', sql`(${table.officialPack} is null) = (${table.officialCode} is null) and (${table.officialCode} is null) = (${table.officialVersion} is null)`),
  check('catalog_item_active_dates', sql`${table.activeUntil} is null or ${table.activeUntil} > ${table.activeFrom}`),
]);
