/**
 * Tables of operation group `findings` of the `payroll` area, prefixed `payroll_`.
 *
 * - `payroll_finding_waiver` (immutable): a waived Payroll Finding of one run revision, stored with
 *   the finding's key and the fingerprint of the facts it was about, so it lapses when they change;
 *   who waived it and why (`payroll_financial`), and whether under sole authority.
 */
import { boolean, index, integer, text } from 'drizzle-orm/pg-core';
import { classified, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';
import { payrollRun } from '../runs/schema';

export const payrollFindingWaiver = tenantTable('payroll_finding_waiver', {
  runId: idColumn('run_id').notNull(),
  revision: integer('revision').notNull(),
  findingKey: text('finding_key').notNull(),
  fingerprint: text('fingerprint').notNull(),
  relationshipId: idColumn('relationship_id'),
  personId: idColumn('person_id'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  reason: classified(text('reason').notNull(), 'payroll_financial'),
  waivedBy: text('waived_by').notNull(),
  waivedAt: instantColumn('waived_at').notNull(),
  soleAuthority: boolean('sole_authority').notNull().default(false),
}, (table, { reference }) => [
  reference(table.runId, payrollRun),
  index('payroll_finding_waiver_run_idx').on(table.organizationId, table.runId, table.revision),
]);
