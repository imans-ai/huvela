/**
 * Tables of operation group `statements` of the `payroll` area, in the `huvela` schema (ADR 0013),
 * prefixed `payroll_`. Re-exported by the area's `schema.ts`.
 *
 * - `payroll_statement`: a Pay Statement: one per relationship, run, Result Version and kind.
 *   `ready` (matched, not published: never visible to its Person), `published` (its Document issued
 *   for the Person), `withheld` (with a reason) or `superseded` (by a later statement of the same
 *   relationship, run and kind, with the reason the Person reads).
 * - `payroll_statement_question`: the Person's question about one statement and payroll's answer
 *   (`open | answered | closed`); it never alters the statement. Its text is the Person's own, read
 *   by them under the self rule and by payroll under its Grants; it carries no class of its own so
 *   that a Person reads their question without a class Permission.
 * - `payroll_payment_evidence` (immutable): proof of payment for a run or one relationship, with the
 *   receipt's Document when one was stored.
 */
import { index, integer, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { STATEMENT_KINDS, payrollResultVersion, payrollStatementMatch } from '../results/schema';
import { payrollRun } from '../runs/schema';

export const STATEMENT_STATES = ['ready', 'published', 'withheld', 'superseded'] as const;
export type StatementState = (typeof STATEMENT_STATES)[number];
export const QUESTION_STATES = ['open', 'answered', 'closed'] as const;
export type QuestionState = (typeof QUESTION_STATES)[number];

export const payrollStatement = tenantTable('payroll_statement', {
  runId: idColumn('run_id').notNull(),
  resultVersionId: idColumn('result_version_id').notNull(),
  matchId: idColumn('match_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  kind: enumColumn('kind', STATEMENT_KINDS).notNull(),
  periodKey: text('period_key').notNull(),
  state: enumColumn('state', STATEMENT_STATES).notNull(),
  documentId: idColumn('document_id'),
  documentVersionId: idColumn('document_version_id'),
  withheldReason: classified(text('withheld_reason'), 'payroll_financial'),
  publishedAt: instantColumn('published_at'),
  publishedBy: text('published_by'),
  supersededBy: idColumn('superseded_by'),
  supersedeReason: text('supersede_reason'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.runId, payrollRun),
  reference(table.resultVersionId, payrollResultVersion),
  reference(table.matchId, payrollStatementMatch),
  index('payroll_statement_person_idx').on(table.organizationId, table.personId, table.state),
  index('payroll_statement_run_idx').on(table.organizationId, table.runId),
]);

export const payrollStatementQuestion = tenantTable('payroll_statement_question', {
  statementId: idColumn('statement_id').notNull(),
  runId: idColumn('run_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  state: enumColumn('state', QUESTION_STATES).notNull(),
  text: text('text').notNull(),
  answer: text('answer'),
  askedBy: text('asked_by').notNull(),
  askedAt: instantColumn('asked_at').notNull(),
  answeredBy: text('answered_by'),
  answeredAt: instantColumn('answered_at'),
  closedAt: instantColumn('closed_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.statementId, payrollStatement),
  index('payroll_statement_question_state_idx').on(table.organizationId, table.state),
]);

export const payrollPaymentEvidence = tenantTable('payroll_payment_evidence', {
  runId: idColumn('run_id').notNull(),
  relationshipId: idColumn('relationship_id'),
  personId: idColumn('person_id'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  documentId: idColumn('document_id'),
  paidOn: localDateColumn('paid_on').notNull(),
  note: classified(text('note'), 'payroll_financial'),
  recordedBy: text('recorded_by').notNull(),
  onBehalfOf: text('on_behalf_of'),
  recordedAt: instantColumn('recorded_at').notNull(),
}, (table, { reference }) => [
  reference(table.runId, payrollRun),
]);
