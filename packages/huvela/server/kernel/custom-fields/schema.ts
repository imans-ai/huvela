/**
 * Tables of the `custom-fields` kernel module, in the `huvela` schema (ADR 0013). Re-exported by
 * `server/db/schema/index.ts`. Only this module reads or writes them.
 *
 * - `custom_field`: a Custom Field an Organization defined on an Extensible Entity: its key, type,
 *   Data Class, labels per data locale, options (for the option types) or Catalog Kind (for a
 *   catalog reference), and whether its values are effective-dated. Never deleted: archived.
 * - `custom_field_value`: the typed values, one Timeline (ADR 0006) per field and record. Its
 *   `subject_id` names that pair (a deterministic id, so the Timeline serialises the writers of one
 *   value); `record_id` is the record of the entity, and the anchors (`person_id`,
 *   `employment_relationship_id`, `legal_entity_id`) say whom the value is about, for the access
 *   projection. A value that is not effective-dated is one row from the beginning of time, so its
 *   edits are kept the same way. A row holds one typed column, or none when the value was cleared;
 *   its Data Class is its field's.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, numeric, text, unique } from 'drizzle-orm/pg-core';
import { DATA_CLASSES, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../db/schema/columns';
import { timelineTable } from '../timeline';

/** The eight field types. */
export const CUSTOM_FIELD_TYPES = ['text', 'number', 'date', 'boolean', 'option', 'multi_option', 'person', 'catalog'] as const;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

/** One choice of an option or multi-option field. */
export interface CustomFieldOption {
  readonly code: string;
  readonly labels: Readonly<Record<string, string>>;
  /** Retired choices stay readable on old values and are no longer offered. */
  readonly active: boolean;
}

export const customField = tenantTable('custom_field', {
  /** The Extensible Entity's key (`people.relationship`). */
  entity: text('entity').notNull(),
  /** Unique per entity, never reused, even once archived. */
  key: text('key').notNull(),
  type: enumColumn('type', CUSTOM_FIELD_TYPES).notNull(),
  dataClass: enumColumn('data_class', DATA_CLASSES).notNull(),
  labels: jsonb('labels').$type<Record<string, string>>().notNull(),
  effectiveDated: boolean('effective_dated').notNull(),
  options: jsonb('options').$type<CustomFieldOption[]>().notNull().default([]),
  /** The Catalog Kind of a catalog reference. */
  catalogKind: text('catalog_kind'),
  archivedAt: instantColumn('archived_at'),
  /** Raised by every change, for `If-Match`. */
  version: integer('version').notNull().default(1),
}, table => [
  unique('custom_field_key_unique').on(table.organizationId, table.entity, table.key),
  index('custom_field_entity_idx').on(table.organizationId, table.entity),
  check('custom_field_catalog_kind', sql`(${table.type} = 'catalog') = (${table.catalogKind} is not null)`),
]);

export const customFieldValue = timelineTable('custom_field_value', {
  fieldId: idColumn('field_id').notNull(),
  entity: text('entity').notNull(),
  recordId: idColumn('record_id').notNull(),
  personId: idColumn('person_id'),
  employmentRelationshipId: idColumn('employment_relationship_id'),
  legalEntityId: idColumn('legal_entity_id'),
  valueText: text('value_text'),
  /** An exact decimal, read back as its string. */
  valueNumber: numeric('value_number'),
  valueDate: localDateColumn('value_date'),
  valueBoolean: boolean('value_boolean'),
  /** An option's code, or a Catalog item's code. */
  valueCode: text('value_code'),
  /** A multi-option field's codes. */
  valueCodes: jsonb('value_codes').$type<string[]>(),
  valuePersonId: idColumn('value_person_id'),
}, (table, { reference }) => [
  reference(table.fieldId, customField),
  index('custom_field_value_record_idx').on(table.organizationId, table.entity, table.recordId),
  index('custom_field_value_person_idx').on(table.organizationId, table.personId),
]);
