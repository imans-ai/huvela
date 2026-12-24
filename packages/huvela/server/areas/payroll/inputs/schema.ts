/**
 * Tables of operation group `inputs` of the `payroll` area, prefixed `payroll_`.
 *
 * - `payroll_input_mapping`: per Legal Entity, a fact type with its qualifier → a Pay Element.
 * - `payroll_entry`: a one-off entry of an open run naming the element directly, with its amount
 *   and derivation (`payroll_financial`); never changed, removed only while the run is open, and
 *   untouchable once the run is approved.
 * - `payroll_input_set`: one collection of a run revision: `working` (refreshed on demand, replaced
 *   by the next refresh), `candidate` (frozen at submission), `frozen` (stored at approval, with the
 *   findings snapshot, the lock and one content hash), `discarded`.
 * - `payroll_input_fact` (immutable): what a source observed, with its quantity, dated segment,
 *   reference and, only when Huvela valued it, an amount (`payroll_financial`).
 * - `payroll_input_line` (immutable): the mapped instruction: relationship, element and
 *   classification version, quantity and unit, amount and derivation, the contractual rate it
 *   refers to (`payroll_financial`).
 */
import { index, integer, jsonb, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, moneyColumns, tenantTable } from '../../../db/schema/columns';
import { payrollRun } from '../runs/schema';

export const INPUT_SET_STATES = ['working', 'candidate', 'frozen', 'discarded'] as const;
export type InputSetState = (typeof INPUT_SET_STATES)[number];

export const LINE_STATES = ['proposed', 'accepted'] as const;

/** A Timeline reading a source used, as stored with a set (the lock receives the full readings). */
export interface StoredReading {
  readonly timeline: string;
  readonly subjectId: string;
  readonly rowId: string | null;
  readonly date: string;
}

export const payrollInputMapping = tenantTable('payroll_input_mapping', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  factType: text('fact_type').notNull(),
  /** The qualifier the mapping applies to (`''` for any). */
  qualifier: text('qualifier').notNull().default(''),
  elementId: idColumn('element_id').notNull(),
  version: integer('version').notNull().default(1),
  updatedAt: instantColumn('updated_at'),
}, table => [
  index('payroll_input_mapping_key_idx').on(table.organizationId, table.legalEntityId, table.factType, table.qualifier),
]);

export const payrollEntry = tenantTable('payroll_entry', {
  runId: idColumn('run_id').notNull(),
  revision: integer('revision').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  elementId: idColumn('element_id').notNull(),
  quantity: text('quantity'),
  unit: text('unit'),
  ...classified({
    ...moneyColumns('value', { scale: 4 }),
    derivation: jsonb('derivation').$type<Readonly<Record<string, unknown>>>().notNull(),
    note: text('note'),
  }, 'payroll_financial'),
  documentId: idColumn('document_id'),
  createdBy: text('created_by').notNull(),
  removedAt: instantColumn('removed_at'),
  removedBy: text('removed_by'),
}, (table, { reference }) => [
  reference(table.runId, payrollRun),
  index('payroll_entry_run_idx').on(table.organizationId, table.runId),
]);

export const payrollInputSet = tenantTable('payroll_input_set', {
  runId: idColumn('run_id').notNull(),
  revision: integer('revision').notNull(),
  state: enumColumn('state', INPUT_SET_STATES).notNull(),
  contentHash: text('content_hash').notNull(),
  sourceRevisions: jsonb('source_revisions').$type<Readonly<Record<string, string>>>().notNull(),
  readings: jsonb('readings').$type<readonly StoredReading[]>().notNull().default([]),
  mappingVersion: text('mapping_version').notNull(),
  /** The findings as they stood when the set was frozen (keys, severity, waiver), never amounts. */
  findings: jsonb('findings').$type<readonly Readonly<Record<string, unknown>>[]>().notNull().default([]),
  lockId: idColumn('lock_id'),
  collectedAt: instantColumn('collected_at').notNull(),
  collectedBy: text('collected_by').notNull(),
  frozenAt: instantColumn('frozen_at'),
}, (table, { reference }) => [
  reference(table.runId, payrollRun),
  index('payroll_input_set_run_idx').on(table.organizationId, table.runId, table.revision, table.state),
]);

export const payrollInputFact = tenantTable('payroll_input_fact', {
  setId: idColumn('set_id').notNull(),
  runId: idColumn('run_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  source: text('source').notNull(),
  factType: text('fact_type').notNull(),
  qualifier: text('qualifier').notNull().default(''),
  quantity: text('quantity'),
  unit: text('unit'),
  segmentFrom: localDateColumn('segment_from'),
  segmentTo: localDateColumn('segment_to'),
  ...classified({
    ...moneyColumns('value', { scale: 4 }),
    detail: jsonb('detail').$type<Readonly<Record<string, unknown>>>().notNull().default({}),
  }, 'payroll_financial'),
  sourceRef: text('source_ref'),
  documentId: idColumn('document_id'),
}, (table, { reference }) => [
  reference(table.setId, payrollInputSet),
  index('payroll_input_fact_set_idx').on(table.organizationId, table.setId, table.relationshipId),
]);

export const payrollInputLine = tenantTable('payroll_input_line', {
  setId: idColumn('set_id').notNull(),
  runId: idColumn('run_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  elementId: idColumn('element_id').notNull(),
  classificationId: idColumn('classification_id'),
  factId: idColumn('fact_id'),
  entryId: idColumn('entry_id'),
  source: text('source').notNull(),
  quantity: text('quantity'),
  unit: text('unit'),
  segmentFrom: localDateColumn('segment_from'),
  segmentTo: localDateColumn('segment_to'),
  ...classified({
    ...moneyColumns('value', { scale: 4 }),
    ...moneyColumns('reference', { scale: 4 }),
    referenceUnit: text('reference_unit'),
    derivation: jsonb('derivation').$type<Readonly<Record<string, unknown>>>().notNull(),
  }, 'payroll_financial'),
  /** The Pay Period of origin, when it is not this run's. */
  originPeriod: text('origin_period'),
  state: enumColumn('state', LINE_STATES).notNull().default('proposed'),
}, (table, { reference }) => [
  reference(table.setId, payrollInputSet),
  index('payroll_input_line_set_idx').on(table.organizationId, table.setId, table.relationshipId),
]);
