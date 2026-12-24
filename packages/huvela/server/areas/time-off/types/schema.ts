/**
 * Tables of operation group `types` of the `time-off` area, in the `huvela` schema (ADR 0013),
 * prefixed `time_off_`. Re-exported by the area's `schema.ts`. No personal data but who recorded a
 * version.
 *
 * - `time_off_absence_type`: a type the Organization holds a record of: its own types (the Catalog
 *   code of their Organization Item) and the pack types whose manager visibility it changed. A pack
 *   type the Organization never touched has no row: the pack answers it.
 * - `time_off_absence_type_version`: the attributes of such a type over time, a Timeline whose
 *   subject is the type row (a change has a date). For a pack type only `managerVisibility` and
 *   `active` are read; its other attributes stay the pack's.
 */
import { boolean, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { enumColumn, tenantTable } from '../../../db/schema/columns';
import { timelineTable } from '../../../kernel/timeline';
import {
  ABSENCE_CATEGORIES, ABSENCE_UNITS, type DeclaredEffects, EVIDENCE_RULES, MANAGER_VISIBILITIES, REQUEST_MODES, TYPE_SOURCES,
} from './ports';

export const timeOffAbsenceType = tenantTable('time_off_absence_type', {
  /** The Catalog code: an Organization Item's for an Organization type, the pack's code for a pack type. */
  code: text('code').notNull(),
  source: enumColumn('source', TYPE_SOURCES).notNull(),
  /** The pack of a pack type; `null` for an Organization type. */
  pack: text('pack'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('time_off_absence_type_code_unique').on(table.organizationId, table.code),
]);

export const timeOffAbsenceTypeVersion = timelineTable('time_off_absence_type_version', {
  category: enumColumn('category', ABSENCE_CATEGORIES).notNull(),
  unit: enumColumn('unit', ABSENCE_UNITS).notNull(),
  requestMode: enumColumn('request_mode', REQUEST_MODES).notNull(),
  evidence: enumColumn('evidence', EVIDENCE_RULES).notNull(),
  evidenceDocumentType: text('evidence_document_type'),
  evidenceDeliveryDays: integer('evidence_delivery_days'),
  partialDays: boolean('partial_days').notNull(),
  openEnd: boolean('open_end').notNull(),
  managerVisibility: enumColumn('manager_visibility', MANAGER_VISIBILITIES).notNull(),
  isProtected: boolean('is_protected').notNull(),
  /** The effects an Organization type declares; `null` for a pack type. */
  effects: jsonb('effects').$type<DeclaredEffects>(),
  /** Whether the type is offered from this date; an ended type keeps its absences. */
  active: boolean('active').notNull(),
}, (table, { reference }) => [
  reference(table.subjectId, timeOffAbsenceType),
]);
