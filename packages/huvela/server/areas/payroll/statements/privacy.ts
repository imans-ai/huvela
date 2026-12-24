/**
 * Processing Registry declarations of operation group `statements` of the `payroll` area:
 * `payroll.statements`, Pay Statements (their files are Documents, declared by the documents
 * kernel), Statement Questions and payment evidence (`payroll_financial`), kept under
 * `payroll.records` as Evidence. Self-access survives termination (ADR 0081).
 *
 * Export: the Person's statements, questions and payment evidence. Erase (the privacy module's
 * disposal path, per Legal Entity): their questions and statements; payment evidence is immutable
 * Evidence and stays.
 */
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { eraseRows, exportRows } from '../runs/privacy-handlers';
import { payrollPaymentEvidence, payrollStatement, payrollStatementQuestion } from './schema';

export const privacy = [
  {
    activity: 'payroll.statements',
    purposeKey: 'huvela.payroll.privacy.statements',
    dataClasses: ['payroll_financial'],
    tables: [payrollStatement, payrollStatementQuestion, payrollPaymentEvidence],
    legalBasis: 'legal_obligation',
    retention: 'payroll.records',
    export: async (ctx: OperationContext, personId: Id) => ({
      statements: await exportRows(ctx, payrollStatement, personId),
      questions: await exportRows(ctx, payrollStatementQuestion, personId),
      payments: await exportRows(ctx, payrollPaymentEvidence, personId),
    }),
    erase: async (ctx: OperationContext, personId: Id, scope: ErasureScope) => {
      await eraseRows(ctx, payrollStatementQuestion, personId, scope);
      await eraseRows(ctx, payrollStatement, personId, scope);
    },
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
