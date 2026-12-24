/**
 * Tables of operation group `requirements/documents` of the `people` area, in the `huvela` schema
 * (ADR 0013), prefixed `people_`. Re-exported by the area's `schema.ts`.
 *
 * - `people_document_type_policy`: the Organization's policy for one document type (a code of the
 *   `documents` kernel's Catalog), over the pack's default: subject, Data Class, retention rule,
 *   expiry tracking and lead time, Acceptance level, who uploads, who reads, the field group it
 *   evidences. One row per type; a type without a row follows the pack's default.
 * - `people_document_requirement`: the Organization's own requirements (type, closed predicates,
 *   trigger, severity, days to send, the justification a "needs justification" type requires), and
 *   its marks on the pack's requirements (`source = 'pack'`, the pack key and the reason it is held
 *   outside Huvela). A pack requirement has no row of its own and cannot be dropped.
 *
 * Neither table holds personal data: they describe types and rules, never a Person.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { DATA_CLASSES, enumColumn, tenantTable } from '../../../../db/schema/columns';
import { DOCUMENT_SUBJECTS, type Predicate, REQUIREMENT_SOURCES, type Reader, SEVERITIES, type Trigger, type Uploader } from './domain/rules';

const column = (name: string) => sql.identifier(name);

export const peopleDocumentTypePolicy = tenantTable('people_document_type_policy', {
  /** A code of the `documents.document_type` Catalog. */
  typeCode: text('type_code').notNull(),
  subject: enumColumn('subject', DOCUMENT_SUBJECTS).notNull(),
  dataClass: enumColumn('data_class', DATA_CLASSES).notNull(),
  retentionRule: text('retention_rule').notNull(),
  tracksExpiry: boolean('tracks_expiry').notNull().default(false),
  expiryLeadDays: integer('expiry_lead_days'),
  acceptanceLevel: text('acceptance_level'),
  uploadedBy: jsonb('uploaded_by').$type<readonly Uploader[]>().notNull().default([]),
  readBy: jsonb('read_by').$type<readonly Reader[]>().notNull().default([]),
  /** The field group the Document evidences (`address`), or `null`. */
  evidences: text('evidences'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('people_document_type_policy_type_unique').on(table.organizationId, table.typeCode),
  check('people_document_type_policy_lead_check', sql`${column('expiry_lead_days')} is null or ${column('expiry_lead_days')} between 0 and 365`),
]);

export const peopleDocumentRequirement = tenantTable('people_document_requirement', {
  source: enumColumn('source', REQUIREMENT_SOURCES).notNull(),
  /** For a mark on a pack requirement: the pack's key of it. */
  packKey: text('pack_key'),
  typeCode: text('type_code').notNull(),
  predicates: jsonb('predicates').$type<readonly Predicate[]>().notNull().default([]),
  trigger: jsonb('trigger').$type<Trigger>().notNull(),
  severity: enumColumn('severity', SEVERITIES).notNull(),
  dueDays: integer('due_days').notNull(),
  /** Why the Job needs a type the pack marks "needs justification". */
  justification: text('justification'),
  heldOutsideReason: text('held_outside_reason'),
  active: boolean('active').notNull().default(true),
  version: integer('version').notNull().default(1),
}, table => [
  unique('people_document_requirement_pack_key_unique').on(table.organizationId, table.packKey),
  check('people_document_requirement_mark_check', sql`(${column('source')} = 'pack') = (${column('pack_key')} is not null)`),
  check('people_document_requirement_due_check', sql`${column('due_days')} between 0 and 365`),
]);
