import { integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import type { Id } from '../../../kernel/ids';
import { classified, enumColumn, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';
import { payrollRun } from '../runs/schema';
import type { BenefitDifference } from './benefit-difference';

export const DISPOSITIONS = ['no_effect', 'difference_on', 'supplementary_run', 'revised_package', 'new_result_requested', 'reopened'] as const;
export type Disposition = (typeof DISPOSITIONS)[number];

export const payrollLateInputDecision = tenantTable('payroll_late_input_decision', {
  runId: idColumn('run_id').notNull(),
  revision: integer('revision').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  changeKey: text('change_key').notNull(),
  disposition: enumColumn('disposition', DISPOSITIONS).notNull(),
  targetRunId: idColumn('target_run_id'),
  ...classified({ reason: text('reason').notNull() }, 'payroll_financial'),
  evidence: classified(jsonb('evidence').$type<Readonly<Record<string, readonly Id[]>>>().notNull().default({}), 'payroll_financial'),
  benefitSnapshotId: idColumn('benefit_snapshot_id'),
  benefitDifference: classified(jsonb('benefit_difference').$type<BenefitDifference & { inputSetId: Id }>(), 'payroll_financial'),
  decidedAt: instantColumn('decided_at').notNull(),
  decidedBy: text('decided_by').notNull(),
}, (table, { reference }) => [
  reference(table.runId, payrollRun),
  reference(table.targetRunId, payrollRun),
  unique('payroll_late_input_decision_change_uq').on(table.organizationId, table.runId, table.revision, table.relationshipId, table.changeKey),
  unique('payroll_late_input_decision_benefit_snapshot_uq').on(table.organizationId, table.benefitSnapshotId),
]);
