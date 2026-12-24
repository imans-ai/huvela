/**
 * The composables of the statement screens, so components never write a path: a run's statements
 * and payment evidence, the Statement Questions for payroll, and "My statements" for the Person.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaQuery } from '../../../kernel/screens';
import { PAYROLL_API } from '../runs/queries';
import type { MyStatementDetail, MyStatementsView, QuestionRow, QuestionState, RunStatementsView } from './types';

export const useRunStatements = (runId: MaybeRefOrGetter<string>): HuvelaQuery<RunStatementsView> =>
  useHuvelaQuery<RunStatementsView>(() => `${PAYROLL_API}/runs/${toValue(runId)}/statements`);

export function useStatementQuestions(state: MaybeRefOrGetter<QuestionState>): HuvelaQuery<readonly QuestionRow[]> {
  return useHuvelaQuery<readonly QuestionRow[]>(`${PAYROLL_API}/questions`, { query: () => ({ state: toValue(state) }), isEmpty: rows => rows.length === 0 });
}

export function useMyStatements(): HuvelaQuery<MyStatementsView> {
  return useHuvelaQuery<MyStatementsView>(`${PAYROLL_API}/me/statements`, { isEmpty: view => view.statements.length === 0 });
}

export const useMyStatement = (id: MaybeRefOrGetter<string>): HuvelaQuery<MyStatementDetail> =>
  useHuvelaQuery<MyStatementDetail>(() => `${PAYROLL_API}/me/statements/${toValue(id)}`);

export const publishUrl = (runId: string): string => `${PAYROLL_API}/runs/${runId}/publish`;
export const withholdUrl = (statementId: string): string => `${PAYROLL_API}/statements/${statementId}/withhold`;
export const paymentsUrl = (runId: string): string => `${PAYROLL_API}/runs/${runId}/payments`;
export const evidenceWaiverUrl = (runId: string): string => `${PAYROLL_API}/runs/${runId}/evidence-waivers`;
export const closeRunUrl = (runId: string): string => `${PAYROLL_API}/runs/${runId}/close`;
export const answerUrl = (questionId: string): string => `${PAYROLL_API}/questions/${questionId}/answer`;
export const closeQuestionUrl = (questionId: string): string => `${PAYROLL_API}/questions/${questionId}/close`;
export const askUrl = `${PAYROLL_API}/me/questions`;
export const closeMyQuestionUrl = (questionId: string): string => `${PAYROLL_API}/me/questions/${questionId}/close`;
/** A short-lived, logged Read Link to one of my statements. */
export const openMyStatementUrl = (statementId: string): string => `${PAYROLL_API}/me/statements/${statementId}/open`;
