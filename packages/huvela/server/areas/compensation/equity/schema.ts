import { boolean, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { DatasetPin } from '../../../kernel/country';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { ReportingCalendar, ReportingEligibility } from './ports';

interface DocumentPin {
  readonly documentId: Id;
  readonly versionId: Id;
}

export const EQUITY_ANSWERS = ['yes', 'no', 'not_applicable'] as const;
export type EquityAnswer = (typeof EQUITY_ANSWERS)[number];

export const compensationEquityReportCycle = tenantTable('compensation_equity_report_cycle', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  establishmentId: idColumn('establishment_id').notNull(),
  period: text('period').notNull(),
  eligibility: jsonb('eligibility').$type<ReportingEligibility>().notNull(),
  voluntary: boolean('voluntary').notNull(),
  calendar: jsonb('calendar').$type<ReportingCalendar>().notNull(),
  calendarPin: jsonb('calendar_pin').$type<DatasetPin>().notNull(),
  questionnairePin: jsonb('questionnaire_pin').$type<DatasetPin>().notNull(),
  questions: jsonb('questions').$type<readonly string[]>().notNull(),
  report: jsonb('report').$type<DocumentPin & { receivedOn: LocalDate }>(),
  publication: jsonb('publication').$type<DocumentPin & { publishedOn: LocalDate; url: string }>(),
  version: integer('version').notNull().default(1),
}, t => [unique('compensation_equity_report_cycle_unit_period_unique').on(t.organizationId, t.establishmentId, t.period)]);

export const compensationEquityQuestionnaireAnswer = tenantTable('compensation_equity_questionnaire_answer', {
  cycleId: idColumn('cycle_id').notNull(),
  revision: integer('revision').notNull(),
  answers: jsonb('answers').$type<Readonly<Record<string, EquityAnswer>>>().notNull(),
  submittedOn: localDateColumn('submitted_on'),
  attestedBy: classified(text('attested_by').notNull(), 'directory'),
}, (t, { reference }) => [
  unique('compensation_equity_questionnaire_revision_unique').on(t.organizationId, t.cycleId, t.revision),
  reference(t.cycleId, compensationEquityReportCycle),
]);

export const compensationEquityPlanFinding = tenantTable('compensation_equity_plan_finding', {
  planId: idColumn('plan_id').notNull(),
  cycleId: idColumn('cycle_id'),
  runId: idColumn('run_id'),
  cohortKey: text('cohort_key'),
  notificationVersionId: idColumn('notification_version_id'),
  notifiedOn: localDateColumn('notified_on'),
  unionParticipation: classified(text('union_participation'), 'compensation_planning'),
  employeeParticipation: classified(text('employee_participation'), 'compensation_planning'),
}, (t, { reference }) => [
  unique('compensation_equity_plan_finding_plan_unique').on(t.organizationId, t.planId),
  reference(t.cycleId, compensationEquityReportCycle),
]);

export const compensationEquityAnalysisVersion = tenantTable('compensation_equity_analysis_version', {
  analysisId: idColumn('analysis_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  revision: integer('revision').notNull(),
  title: text('title').notNull(),
  referenceOn: localDateColumn('reference_on').notNull(),
  currency: text('currency').notNull(),
  reference: text('reference').$type<'male' | 'female'>().notNull(),
  minimum: integer('minimum').notNull(),
  factor: text('factor').$type<'establishment' | null>(),
}, t => [unique('compensation_equity_analysis_revision_unique').on(t.organizationId, t.analysisId, t.revision)]);

export const compensationEquityRun = tenantTable('compensation_equity_run', {
  analysisVersionId: idColumn('analysis_version_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  releaseId: idColumn('release_id').notNull(),
  populationHash: text('population_hash').notNull(),
  populationCount: integer('population_count').notNull(),
  snapshot: jsonb('snapshot').$type<import('./analyses').RunSnapshot>().notNull(),
}, (t, { reference }) => [reference(t.analysisVersionId, compensationEquityAnalysisVersion)]);

export const compensationEquityRunPublication = tenantTable('compensation_equity_run_publication', {
  runId: idColumn('run_id').notNull(),
}, (t, { reference }) => [unique('compensation_equity_run_publication_run_unique').on(t.organizationId, t.runId), reference(t.runId, compensationEquityRun)]);

export const compensationEquityCohortAssessment = tenantTable('compensation_equity_cohort_assessment', {
  runId: idColumn('run_id').notNull(),
  cohortKey: text('cohort_key').notNull(),
  outcome: text('outcome').notNull(),
  reason: text('reason').notNull(),
  evidence: classified(text('evidence'), 'compensation_planning'),
}, (t, { reference }) => [reference(t.runId, compensationEquityRun)]);

export const compensationPayInformationRequest = tenantTable('compensation_pay_information_request', {
  relationshipId: classified(idColumn('relationship_id').notNull(), 'employment'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  answer: classified(jsonb('answer').$type<import('./analyses').InformationAnswer>(), 'compensation'),
  version: integer('version').notNull().default(1),
});
