/**
 * Tables of operation group `handoff` of the `payroll` area, prefixed `payroll_`.
 *
 * - `payroll_package`: the Hand-off Package of one run revision, its identity and content hash
 *   fixed at approval; rendering is Due Work, which stores the rendered file here
 *   (`payroll_financial`) with its SHA-256, never changed afterwards. A revision names the package
 *   it supersedes and its hash. The area keeps its own file instead of an issued Document: storing
 *   a Document needs `huvela.documents.manage`, which no payroll profile holds and the Due Work's
 *   machine actor never has (see `package.ts`).
 * - `payroll_dispatch` (immutable): how a package left (`read_link | download | outside`), to whom,
 *   when, by whom and on whose behalf.
 * - `payroll_refusal` (immutable): the processor's refusal of a package, with its reason.
 */
import { index, integer, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';
import { payrollInputSet } from '../inputs/schema';
import { payrollRun } from '../runs/schema';

export const PACKAGE_STATES = ['rendering', 'ready'] as const;
export const DISPATCH_CHANNELS = ['read_link', 'download', 'outside'] as const;
export type DispatchChannel = (typeof DISPATCH_CHANNELS)[number];

export const payrollPackage = tenantTable('payroll_package', {
  runId: idColumn('run_id').notNull(),
  revision: integer('revision').notNull(),
  inputSetId: idColumn('input_set_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  schemaVersion: integer('schema_version').notNull(),
  contentHash: text('content_hash').notNull(),
  supersedesId: idColumn('supersedes_id'),
  supersedesHash: text('supersedes_hash'),
  state: enumColumn('state', PACKAGE_STATES).notNull(),
  /** The rendered file (HTML with the canonical JSON inside), once rendered. */
  content: classified(text('content'), 'payroll_financial'),
  /** SHA-256 of the rendered file's bytes. */
  fileSha256: text('file_sha256'),
  renderedAt: instantColumn('rendered_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.runId, payrollRun),
  reference(table.inputSetId, payrollInputSet),
  index('payroll_package_run_idx').on(table.organizationId, table.runId, table.revision),
]);

export const payrollDispatch = tenantTable('payroll_dispatch', {
  packageId: idColumn('package_id').notNull(),
  runId: idColumn('run_id').notNull(),
  channel: enumColumn('channel', DISPATCH_CHANNELS).notNull(),
  recipient: text('recipient').notNull(),
  at: instantColumn('at').notNull(),
  note: classified(text('note'), 'payroll_financial'),
  evidenceDocumentId: idColumn('evidence_document_id'),
  recordedBy: text('recorded_by').notNull(),
  onBehalfOf: text('on_behalf_of'),
}, (table, { reference }) => [
  reference(table.packageId, payrollPackage),
]);

export const payrollRefusal = tenantTable('payroll_refusal', {
  packageId: idColumn('package_id').notNull(),
  runId: idColumn('run_id').notNull(),
  revision: integer('revision').notNull(),
  reason: classified(text('reason').notNull(), 'payroll_financial'),
  recordedBy: text('recorded_by').notNull(),
  onBehalfOf: text('on_behalf_of'),
  at: instantColumn('at').notNull(),
}, (table, { reference }) => [
  reference(table.packageId, payrollPackage),
]);
