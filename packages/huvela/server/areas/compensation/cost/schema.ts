import { integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { timelineTable } from '../../../kernel/timeline';
import type { BudgetKind } from './domain/cost';

export interface BudgetPlanLine {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly keyId: Id;
  readonly month: LocalDate;
  readonly currency: string;
  readonly plannedFte: string | null;
  readonly jobId: Id | null;
  readonly positionId: Id | null;
  readonly kind: BudgetKind;
  readonly source: 'entered' | 'seeded' | 'imported';
}

export interface CostFact {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly unitId: Id | null;
  readonly costCentreId: Id | null;
  readonly day: LocalDate;
  readonly currency: string | null;
  readonly component: string;
  readonly amount: string | null;
  readonly fte: string | null;
  readonly status: 'estimated' | 'actual' | 'needs_review' | 'unavailable';
  readonly pins: readonly string[];
}

export type CostBasis = 'contractual' | 'actual';
export const compensationLoadingAssumption = timelineTable('compensation_loading_assumption', {
  name: text('name').notNull(),
  currency: text('currency').notNull(),
  rate: text('rate').notNull(),
  fixedMonthly: text('fixed_monthly').notNull(),
  paymentsPerYear: integer('payments_per_year').notNull(),
});

export const compensationCostSnapshot = tenantTable('compensation_cost_snapshot', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  month: localDateColumn('month').notNull(),
  basis: enumColumn('basis', ['contractual', 'actual']).notNull(),
  revision: integer('revision').notNull(),
  facts: classified(jsonb('facts').$type<readonly CostFact[]>().notNull(), 'compensation', 'payroll_financial'),
}, t => [unique('compensation_cost_snapshot_revision_unique').on(t.organizationId, t.legalEntityId, t.month, t.basis, t.revision)]);

export const compensationPeopleBudget = tenantTable('compensation_people_budget', {
  year: integer('year').notNull(),
}, t => [unique().on(t.organizationId, t.year)]);

export type BudgetState = 'draft' | 'in_approval' | 'approved' | 'superseded';
export const compensationPeopleBudgetVersion = tenantTable('compensation_people_budget_version', {
  budgetId: idColumn('budget_id').notNull(),
  name: text('name').notNull(),
  axis: enumColumn('axis', ['unit', 'cost_centre']).notNull(),
  state: enumColumn('state', ['draft', 'in_approval', 'approved', 'superseded']).notNull(),
  approvalCaseId: idColumn('approval_case_id'),
  sourceVersionId: idColumn('source_version_id'),
  meritRate: classified(text('merit_rate'), 'compensation_planning'),
  version: integer('version').notNull().default(1),
}, (t, h) => [h.reference(t.budgetId, compensationPeopleBudget)]);

// Plans and money live in separate columns so the plan-only read never selects amounts.
export const compensationPeopleBudgetLine = tenantTable('compensation_people_budget_line', {
  versionId: idColumn('version_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  keyId: idColumn('key_id').notNull(),
  month: localDateColumn('month').notNull(),
  currency: text('currency').notNull(),
  plannedFte: text('planned_fte'),
  amount: classified(text('amount'), 'compensation_planning'),
  jobId: idColumn('job_id'),
  positionId: idColumn('position_id'),
  kind: enumColumn('kind', ['existing', 'addition', 'reduction']).notNull(),
  source: enumColumn('source', ['entered', 'seeded', 'imported']).notNull(),
}, (t, h) => [h.reference(t.versionId, compensationPeopleBudgetVersion)]);
