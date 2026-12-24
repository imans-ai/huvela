/**
 * Processing Registry declarations of operation group `late-inputs` of the `payroll` area. Spread
 * into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { exportRows } from '../runs/privacy-handlers';
import { payrollLateInputDecision } from './schema';

export const privacy = [{
  activity: 'payroll.late_inputs', purposeKey: 'huvela.payroll.privacy.late_inputs', dataClasses: ['payroll_financial'],
  tables: [payrollLateInputDecision], legalBasis: 'legal_obligation', retention: 'payroll.records',
  export: (ctx, personId) => exportRows(ctx, payrollLateInputDecision, personId),
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
