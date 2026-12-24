/**
 * Tables of operation group `results` of the `payroll` area, in the `huvela` schema (ADR 0013),
 * prefixed `payroll_`. Re-exported by the area's `schema.ts`.
 *
 * - `payroll_result_version`: one Payroll Result returned for a run's package, level 1 (documents)
 *   or level 2 (structured, imported): `received → accepted`, or `superseded` by the next version.
 *   Huvela never invents calculation provenance for it.
 * - `payroll_result_file`: one returned file, held until its statement is published
 *   (`payroll_financial`, base64). It is never readable by the Person it is about: the documents
 *   kernel has no draft hidden from its Person, and storing a Document needs
 *   `huvela.documents.manage`, which the processor never holds. The content is cleared once the
 *   file is published (the Document then holds it) or dismissed.
 * - `payroll_statement_match`: the matching queue: the relationship a file is proposed for, its
 *   statement kind, what the proposal rests on and its state (`proposed | confirmed | quarantined
 *   | dismissed`). A quarantined file blocks acceptance.
 * - `payroll_variance`: a reconciliation difference of a result version (`missing | unexpected` at
 *   level 1), resolved `accepted_from_processor` with a reason or `sent_back`.
 */
import { index, integer, jsonb, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';
import { payrollPackage } from '../handoff/schema';
import { payrollRun } from '../runs/schema';

export const RESULT_STATES = ['received', 'accepted', 'superseded'] as const;
export type ResultState = (typeof RESULT_STATES)[number];
export const MATCH_STATES = ['proposed', 'confirmed', 'quarantined', 'dismissed'] as const;
export type MatchState = (typeof MATCH_STATES)[number];
export const VARIANCE_KINDS = ['missing', 'quantity_differs', 'amount_differs', 'unexpected'] as const;
export type VarianceKind = (typeof VARIANCE_KINDS)[number];
export const VARIANCE_RESOLUTIONS = ['accepted_from_processor', 'sent_back'] as const;
export type VarianceResolution = (typeof VARIANCE_RESOLUTIONS)[number];
/** The document types of Pay Statements, also the document-type Catalog codes they are stored under. */
export const STATEMENT_KINDS = ['payslip', 'thirteenth_statement', 'vacation_receipt', 'termination_statement', 'income_statement', 'payment_receipt'] as const;
export type StatementKind = (typeof STATEMENT_KINDS)[number];

/** What a match proposal rests on. */
export interface MatchBasis {
  readonly rule: 'registration_number_in_file_name' | 'assigned_by_person' | 'none';
  readonly registrationNumber: string | null;
}

export const payrollResultVersion = tenantTable('payroll_result_version', {
  runId: idColumn('run_id').notNull(),
  packageId: idColumn('package_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  number: integer('number').notNull(),
  level: integer('level').notNull().default(1),
  state: enumColumn('state', RESULT_STATES).notNull(),
  receivedBy: text('received_by').notNull(),
  onBehalfOf: text('on_behalf_of'),
  receivedAt: instantColumn('received_at').notNull(),
  note: classified(text('note'), 'payroll_financial'),
  mappingVersion: text('mapping_version'),
  importRunId: idColumn('import_run_id'),
  acceptedBy: text('accepted_by'),
  acceptedAt: instantColumn('accepted_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.runId, payrollRun),
  reference(table.packageId, payrollPackage),
  index('payroll_result_version_run_idx').on(table.organizationId, table.runId, table.number),
]);

export interface ComparedValues {
  readonly elementCode: string | null;
  readonly processorCode: string | null;
  readonly quantity: string | null;
  readonly unit: string | null;
  readonly amount: string | null;
  readonly currency: string | null;
}

export const payrollResultLine = tenantTable('payroll_result_line', {
  resultVersionId: idColumn('result_version_id').notNull(),
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  elementId: idColumn('element_id').notNull(),
  elementClass: text('element_class').notNull(),
  financial: classified(jsonb('financial').$type<ComparedValues>(), 'payroll_financial'),
  restricted: classified(jsonb('restricted').$type<ComparedValues>(), 'payroll_restricted'),
}, (table, { reference }) => [
  reference(table.resultVersionId, payrollResultVersion),
  index('payroll_result_line_version_idx').on(table.organizationId, table.resultVersionId),
]);

export interface LineComparison {
  readonly sent: ComparedValues | null;
  readonly returned: ComparedValues | null;
  readonly issue?: 'deduction_without_authorisation' | 'control_totals';
}

export const payrollResultFile = tenantTable('payroll_result_file', {
  resultVersionId: idColumn('result_version_id').notNull(),
  runId: idColumn('run_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  fileName: text('file_name').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  sha256: text('sha256').notNull(),
  /** The file's bytes in base64 until it is published or dismissed; `null` afterwards. */
  content: classified(text('content'), 'payroll_financial'),
  clearedAt: instantColumn('cleared_at'),
}, (table, { reference }) => [
  reference(table.resultVersionId, payrollResultVersion),
]);

export const payrollStatementMatch = tenantTable('payroll_statement_match', {
  resultVersionId: idColumn('result_version_id').notNull(),
  fileId: idColumn('file_id').notNull(),
  runId: idColumn('run_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  relationshipId: idColumn('relationship_id'),
  personId: idColumn('person_id'),
  kind: enumColumn('kind', STATEMENT_KINDS).notNull(),
  basis: jsonb('basis').$type<MatchBasis>().notNull(),
  state: enumColumn('state', MATCH_STATES).notNull(),
  /** Why a file is quarantined (`no_match`, `ambiguous`, `sent_to_quarantine`) or dismissed (the person's text). */
  reason: text('reason'),
  decidedBy: text('decided_by'),
  decidedAt: instantColumn('decided_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.resultVersionId, payrollResultVersion),
  reference(table.fileId, payrollResultFile),
  index('payroll_statement_match_version_idx').on(table.organizationId, table.resultVersionId, table.state),
]);

export const payrollVariance = tenantTable('payroll_variance', {
  resultVersionId: idColumn('result_version_id').notNull(),
  runId: idColumn('run_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  kind: enumColumn('kind', VARIANCE_KINDS).notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  financial: classified(jsonb('financial').$type<LineComparison>(), 'payroll_financial'),
  restricted: classified(jsonb('restricted').$type<LineComparison>(), 'payroll_restricted'),
  mustReplace: integer('must_replace').notNull().default(0),
  resolution: enumColumn('resolution', VARIANCE_RESOLUTIONS),
  reason: classified(text('reason'), 'payroll_financial'),
  decidedBy: text('decided_by'),
  decidedAt: instantColumn('decided_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.resultVersionId, payrollResultVersion),
  index('payroll_variance_version_idx').on(table.organizationId, table.resultVersionId),
]);
