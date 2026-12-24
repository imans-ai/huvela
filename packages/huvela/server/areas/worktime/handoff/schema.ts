/**
 * Tables of operation group `handoff` of the `worktime` area, in the `huvela` schema, prefixed
 * `worktime_`.
 *
 * - `worktime_handoff`: an immutable revision per Legal Entity and Time Period listing the Time Sheet
 *   versions it includes. A new revision is issued each time closing adds sheets (a sheet closed for
 *   the first time, or again after a reopening).
 * - `worktime_handoff_acceptance`: payroll's acceptance of a revision, recorded apart from the
 *   immutable revision; a download never counts as acceptance.
 * - `worktime_time_quantity`: immutable Time Quantities of a revision (durations and rates, never money).
 * - `worktime_export_profile`: per Legal Entity, how kinds and dimensions map to an external
 *   payroll's item codes; a new version replaces the mappings in place.
 * - `worktime_handoff_export`: the log of every CSV produced (who, when, which profile version, the
 *   file's hash).
 */
import { index, integer, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';

export const QUANTITY_UNITS = ['second', 'day', 'count'] as const;
export const QUANTITY_ORIGINS = ['computed', 'carried'] as const;
export const DAY_KINDS = ['normal', 'rest', 'holiday'] as const;

export interface Dimensions {
  readonly band?: 1 | 2;
  readonly night?: boolean;
  readonly dayKind?: (typeof DAY_KINDS)[number];
}

export interface ProfileMapping {
  readonly kind: string;
  readonly band?: 1 | 2 | null;
  readonly night?: boolean | null;
  readonly dayKind?: (typeof DAY_KINDS)[number] | null;
  readonly code: string;
}

export const worktimeHandoff = tenantTable('worktime_handoff', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  periodId: idColumn('period_id').notNull(),
  competence: text('competence').notNull(),
  /** The Pay Period of the Time Period, opaque. */
  payPeriodRef: text('pay_period_ref'),
  revision: integer('revision').notNull(),
  sheetIds: jsonb('sheet_ids').$type<readonly string[]>().notNull(),
  /** How many of its sheets are a termination's final sheet. */
  finalSheets: integer('final_sheets').notNull().default(0),
  issuedAt: instantColumn('issued_at').notNull(),
  issuedBy: classified(text('issued_by').notNull(), 'directory'),
}, table => [
  uniqueIndex('worktime_handoff_revision_unique').on(table.organizationId, table.periodId, table.revision),
  index('worktime_handoff_entity_idx').on(table.organizationId, table.legalEntityId, table.competence),
]);

export const worktimeHandoffAcceptance = tenantTable('worktime_handoff_acceptance', {
  handoffId: idColumn('handoff_id').notNull(),
  acceptedAt: instantColumn('accepted_at').notNull(),
  acceptedBy: classified(text('accepted_by').notNull(), 'directory'),
  note: text('note'),
}, (table, { reference }) => [
  reference(table.handoffId, worktimeHandoff),
  uniqueIndex('worktime_handoff_acceptance_unique').on(table.organizationId, table.handoffId),
]);

export const worktimeTimeQuantity = tenantTable('worktime_time_quantity', {
  handoffId: idColumn('handoff_id').notNull(),
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  sheetId: idColumn('sheet_id').notNull(),
  sheetVersion: integer('sheet_version').notNull(),
  competence: text('competence').notNull(),
  originCompetence: text('origin_competence'),
  originDay: localDateColumn('origin_day'),
  kind: text('kind').notNull(),
  unit: enumColumn('unit', QUANTITY_UNITS).notNull(),
  value: classified(integer('value').notNull(), 'time'),
  dimensions: jsonb('dimensions').$type<Dimensions>().notNull(),
  premiumRate: classified(text('premium_rate'), 'time'),
  origin: enumColumn('origin', QUANTITY_ORIGINS).notNull(),
  sourceResultIds: jsonb('source_result_ids').$type<readonly string[]>().notNull(),
}, (table, { reference }) => [
  reference(table.handoffId, worktimeHandoff),
  index('worktime_time_quantity_handoff_idx').on(table.organizationId, table.handoffId),
  index('worktime_time_quantity_relationship_idx').on(table.organizationId, table.relationshipId),
]);

export const worktimeExportProfile = tenantTable('worktime_export_profile', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  name: text('name').notNull(),
  mappings: jsonb('mappings').$type<readonly ProfileMapping[]>().notNull(),
  updatedAt: instantColumn('updated_at').notNull(),
  updatedBy: classified(text('updated_by').notNull(), 'directory'),
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('worktime_export_profile_entity_unique').on(table.organizationId, table.legalEntityId),
]);

export const worktimeHandoffExport = tenantTable('worktime_handoff_export', {
  handoffId: idColumn('handoff_id').notNull(),
  profileId: idColumn('profile_id'),
  profileVersion: integer('profile_version'),
  fileName: text('file_name').notNull(),
  sha256: text('sha256').notNull(),
  rows: integer('rows').notNull(),
  exportedAt: instantColumn('exported_at').notNull(),
  exportedBy: classified(text('exported_by').notNull(), 'directory'),
}, (table, { reference }) => [
  reference(table.handoffId, worktimeHandoff),
  index('worktime_handoff_export_handoff_idx').on(table.organizationId, table.handoffId),
]);
