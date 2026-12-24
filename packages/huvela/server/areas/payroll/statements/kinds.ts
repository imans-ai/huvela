/**
 * The subject kinds, capabilities, pages and events of the `statements` group. Events carry
 * references and dates only, never an amount.
 *
 * - `huvela.payroll.publish`: publishing and withholding statements (a Grant only).
 * - `huvela.payroll.view_own`: "My statements", the person's own published statements, under the
 *   self rule only, open to workers and former workers (ADR 0081 gives a former worker their
 *   payslips).
 * - `huvela.payroll.ask`: asking a question about one's own statement, the self rule's write, open
 *   to the same stages. Registered under this area's codes, never under `huvela.self.use`.
 */
import type { PermissionCode } from '@imans/app-kit';
import { z } from 'zod';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';

export const payrollStatementKind = defineSubjectKind('payroll_statement');
export const payrollQuestionKind = defineSubjectKind('payroll_statement_question');

export const PUBLISH: PermissionCode = 'huvela.payroll.publish';
export const VIEW_OWN: PermissionCode = 'huvela.payroll.view_own';
export const ASK: PermissionCode = 'huvela.payroll.ask';

/** For me › My statements, and one statement. */
export const MY_STATEMENTS_PAGE = '/huvela/me/statements';
export const myStatementPage = (statementId: string) => `${MY_STATEMENTS_PAGE}/${statementId}`;
/** Payroll's list of Statement Questions. */
export const QUESTIONS_PAGE = '/huvela/payroll/questions';

const run = {
  runId: Id.schema,
  legalEntityId: Id.schema,
  revision: z.number().int(),
  periodKey: z.string(),
  runKind: z.string(),
};

/** Statements of a run were published (how many, and the payment date). */
export const statementsPublished = defineEventType('payroll.statements.published.v1', z.object({ ...run, count: z.number().int(), paymentDate: LocalDate.schema }));
export const vacationEvidenceRecorded = defineEventType('payroll.vacation.evidenced.v1', z.object({
  programmingId: Id.schema, relationshipId: Id.schema, absenceIds: z.array(Id.schema),
  kind: z.enum(['payment', 'receipt']), evidenceId: Id.schema,
}));
/** A run was closed: result accepted, publication and payment evidenced or waived. */
export const runClosed = defineEventType('payroll.run.closed.v1', z.object(run));
