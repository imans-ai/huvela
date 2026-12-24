/**
 * Tables of operation group `variable` of the `compensation` area, in the `huvela` schema (ADR
 * 0013), prefixed `compensation_`. Re-exported by the area's `schema.ts`.
 */
import { integer, jsonb, numeric, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { RelationshipPredicate } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import type { CalculationRow, Period, Shape } from './domain/calculation';
import { type Classification, type Instrument, NATURES, PLAN_KINDS, SETTLEMENTS } from './ports';

export interface PlanTerms {
  readonly period: Period;
  readonly shape: Shape;
  readonly eligibility: readonly RelationshipPredicate[];
  readonly payments: readonly LocalDate[];
  readonly proration: 'none' | 'days' | 'months';
  readonly excludeLeavers?: boolean;
  readonly target?: { readonly amount?: string; readonly percent?: string; readonly byGrade?: Readonly<Record<string, string>>; readonly byLevel?: Readonly<Record<string, string>> };
  readonly budget?: string;
  readonly gradePoints?: Readonly<Record<string, string>>;
}

export const variablePlan = tenantTable('compensation_variable_plan', {
  name: text('name').notNull(),
  kind: enumColumn('kind', PLAN_KINDS).notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  currency: text('currency').notNull(),
  payElementClass: text('pay_element_class').notNull(),
  version: integer('version').notNull().default(1),
});

export const planInstrument = tenantTable('compensation_plan_instrument', {
  planId: idColumn('plan_id').notNull(),
  instrument: classified(jsonb('instrument').$type<Instrument>().notNull(), 'compensation'),
}, (table, { reference }) => [reference(table.planId, variablePlan)]);

export const natureClassification = tenantTable('compensation_nature_classification', {
  planId: idColumn('plan_id').notNull(),
  classification: classified(jsonb('classification').$type<Classification>().notNull(), 'compensation'),
  classifier: classified(text('classifier').notNull(), 'directory'),
}, (table, { reference }) => [reference(table.planId, variablePlan)]);

export const variablePlanVersion = tenantTable('compensation_variable_plan_version', {
  planId: idColumn('plan_id').notNull(),
  approvalCaseId: idColumn('approval_case_id').notNull(),
  terms: classified(jsonb('terms').$type<PlanTerms>().notNull(), 'compensation'),
  instrument: classified(jsonb('instrument').$type<Instrument>(), 'compensation'),
  classification: classified(jsonb('classification').$type<Classification>().notNull(), 'compensation'),
  packRelease: text('pack_release').notNull(),
  warnings: jsonb('warnings').$type<readonly string[]>().notNull(),
}, (table, { reference }) => [reference(table.planId, variablePlan)]);

export const variableOverride = tenantTable('compensation_variable_override', {
  planId: idColumn('plan_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  approvalCaseId: idColumn('approval_case_id').notNull(),
  validFrom: localDateColumn('valid_from').notNull(),
  validTo: localDateColumn('valid_to').notNull(),
  mode: enumColumn('mode', ['include', 'exclude', 'target'] as const).notNull(),
  target: classified(text('target'), 'compensation'),
  reason: classified(text('reason').notNull(), 'compensation'),
}, (table, { reference }) => [reference(table.planId, variablePlan)]);

export const measureResult = tenantTable('compensation_measure_result', {
  versionId: idColumn('version_id').notNull(),
  measure: text('measure').notNull(),
  scopeRef: idColumn('scope_ref').notNull(),
  value: classified(text('value'), 'compensation'),
  source: enumColumn('source', ['manual', 'import'] as const).notNull(),
  evidence: classified(text('evidence').notNull(), 'compensation'),
}, (table, { reference }) => [reference(table.versionId, variablePlanVersion)]);

export const RUN_STATES = ['calculated', 'in_review', 'in_approval', 'approved', 'delivering', 'closed'] as const;
export const DECISIONS = ['calculated', 'adjusted', 'approved', 'cancelled'] as const;
export const DELIVERIES = ['pending', 'submitted', 'accepted', 'rejected', 'exported', 'withdrawn'] as const;

export const awardRun = tenantTable('compensation_award_run', {
  versionId: idColumn('version_id').notNull(),
  installment: integer('installment').notNull(),
  state: enumColumn('state', RUN_STATES).notNull().default('calculated'),
  approvalCaseId: idColumn('approval_case_id'),
  periodLockId: idColumn('period_lock_id'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [reference(table.versionId, variablePlanVersion), unique('compensation_award_run_installment_unique').on(table.organizationId, table.versionId, table.installment)]);

export const spotBudget = tenantTable('compensation_spot_budget', {
  unitId: idColumn('unit_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  year: integer('year').notNull(),
  currency: text('currency').notNull(),
  amount: classified(numeric('amount', { precision: 24, scale: 4 }).notNull(), 'compensation'),
  version: integer('version').notNull().default(1),
}, table => [unique('compensation_spot_budget_scope_unique').on(table.organizationId, table.legalEntityId, table.unitId, table.year, table.currency)]);

export const award = tenantTable('compensation_award', {
  runId: idColumn('run_id'),
  spotBudgetId: idColumn('spot_budget_id'),
  approvalCaseId: idColumn('approval_case_id'),
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  currency: text('currency').notNull(),
  nature: enumColumn('nature', NATURES).notNull(),
  amount: classified(numeric('amount', { precision: 24, scale: 4 }), 'compensation'),
  missing: classified(jsonb('missing').$type<readonly string[]>().notNull(), 'compensation'),
  snapshot: classified(jsonb('snapshot').$type<CalculationRow & { readonly resultRefs: readonly string[]; readonly warnings?: readonly string[] }>(), 'compensation'),
  reason: classified(text('reason'), 'compensation'),
  decision: enumColumn('decision', DECISIONS).notNull().default('calculated'),
  delivery: enumColumn('delivery', DELIVERIES).notNull().default('pending'),
  deliveryReason: classified(text('delivery_reason'), 'compensation'),
  settlement: enumColumn('settlement', SETTLEMENTS).notNull().default('unknown'),
  settlementEvidence: classified(text('settlement_evidence'), 'compensation'),
  payment: localDateColumn('payment').notNull(),
  paidOn: localDateColumn('paid_on'),
  periodFrom: localDateColumn('period_from').notNull(),
  periodTo: localDateColumn('period_to').notNull(),
  payElementClass: text('pay_element_class').notNull(),
  revision: integer('revision').notNull().default(1),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [reference(table.runId, awardRun), reference(table.spotBudgetId, spotBudget), unique('compensation_award_run_relationship_unique').on(table.organizationId, table.runId, table.relationshipId)]);

export const awardAdjustment = tenantTable('compensation_award_adjustment', {
  awardId: idColumn('award_id').notNull(),
  revision: integer('revision').notNull(),
  amount: classified(numeric('amount', { precision: 24, scale: 4 }), 'compensation'),
  reason: classified(text('reason').notNull(), 'compensation'),
}, (table, { reference }) => [reference(table.awardId, award), unique('compensation_award_adjustment_revision_unique').on(table.organizationId, table.awardId, table.revision)]);

export const recovery = tenantTable('compensation_recovery', {
  awardId: idColumn('award_id').notNull(),
  amount: classified(numeric('amount', { precision: 24, scale: 4 }).notNull(), 'compensation'),
  reason: classified(text('reason').notNull(), 'compensation'),
}, (table, { reference }) => [reference(table.awardId, award)]);

export const paymentHistory = tenantTable('compensation_variable_payment_history', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  paidOn: localDateColumn('paid_on').notNull(),
  evidence: classified(text('evidence').notNull(), 'compensation'),
}, table => [unique('compensation_variable_payment_history_ref_unique').on(table.organizationId, table.legalEntityId, table.personId, table.evidence)]);
