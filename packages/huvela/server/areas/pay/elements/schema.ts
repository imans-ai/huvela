/**
 * Tables of operation group `elements` of the `pay` area, in the `huvela` schema (ADR 0013),
 * prefixed `pay_`. Re-exported by the area's `schema.ts`.
 *
 * - `pay_element`: a Pay Element of the Organization: code, names per data locale (or the copy key
 *   of a starter element), kind, input unit, the Calculation Kinds it allows, recurrence, change
 *   channel and whether it counts as fixed pay. Archived, never deleted. No personal data.
 * - `pay_element_classification`: one version of an element's classification for one Legal
 *   Entity, effective from the first day of a Pay Period until the next version: activation, the
 *   pack's part (Brazil: nature, type, incidence codes), its state (`proposed | approved`), who
 *   proposed and approved it, the evidence and the Approval Case, and the fields the pack left for
 *   a specialist, and the pins of the datasets it was checked against. A version is never rewritten
 *   once approved: a change of nature or incidence is a new version. No personal data.
 * Nothing of `payroll` references them by a foreign key.
 */
import { boolean, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import type { DatasetPin } from '../../../kernel/country';
import { enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { CHANGE_CHANNELS, CLASSIFICATION_STATES, type CalculationKind, ELEMENT_KINDS, ELEMENT_SOURCES, INPUT_UNITS, RECURRENCES } from './domain/elements';

export const payElement = tenantTable('pay_element', {
  code: text('code').notNull(),
  /** Names typed by the Organization, by data locale. */
  names: jsonb('names').$type<Readonly<Record<string, string>>>().notNull().default({}),
  /** The copy key of a starter element's name, shown when no name was typed. */
  labelKey: text('label_key'),
  kind: enumColumn('kind', ELEMENT_KINDS).notNull(),
  inputUnit: enumColumn('input_unit', INPUT_UNITS).notNull(),
  calculationKinds: jsonb('calculation_kinds').$type<readonly CalculationKind[]>().notNull().default([]),
  recurrence: enumColumn('recurrence', RECURRENCES).notNull(),
  changeChannel: enumColumn('change_channel', CHANGE_CHANNELS).notNull(),
  fixedPay: boolean('fixed_pay').notNull().default(false),
  source: enumColumn('source', ELEMENT_SOURCES).notNull(),
  /** The pack whose starter set added it. */
  packCode: text('pack_code'),
  archivedAt: instantColumn('archived_at'),
  version: integer('version').notNull().default(1),
  updatedAt: instantColumn('updated_at'),
}, table => [
  unique('pay_element_code_unique').on(table.organizationId, table.code),
]);

export const payElementClassification = tenantTable('pay_element_classification', {
  elementId: idColumn('element_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The first day of the Pay Period the version takes effect from. */
  validFrom: localDateColumn('valid_from').notNull(),
  active: boolean('active').notNull().default(true),
  packCode: text('pack_code'),
  packData: jsonb('pack_data').$type<Readonly<Record<string, unknown>>>().notNull().default({}),
  needsSpecialist: jsonb('needs_specialist').$type<readonly string[]>().notNull().default([]),
  /** The Statutory Datasets the pack part was checked against, as pinned when it was proposed. */
  datasetPins: jsonb('dataset_pins').$type<readonly DatasetPin[]>().notNull().default([]),
  state: enumColumn('state', CLASSIFICATION_STATES).notNull(),
  proposedBy: text('proposed_by').notNull(),
  proposedAt: instantColumn('proposed_at').notNull(),
  /** What the proposal rests on: a note, a Document reference, the Import Run of a processor table. */
  evidence: text('evidence'),
  approvalCaseId: idColumn('approval_case_id'),
  approvedBy: text('approved_by'),
  approvedAt: instantColumn('approved_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.elementId, payElement),
  unique('pay_element_classification_version_unique').on(table.organizationId, table.elementId, table.legalEntityId, table.validFrom),
  index('pay_element_classification_entity_idx').on(table.organizationId, table.legalEntityId, table.state),
]);
