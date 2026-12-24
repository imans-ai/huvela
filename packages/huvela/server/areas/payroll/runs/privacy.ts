import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { exportRows } from './privacy-handlers';
import { payrollRun } from './schema';

export const privacy = [{
  activity: 'payroll.individual_runs',
  purposeKey: 'huvela.payroll.privacy.individual_runs',
  dataClasses: ['payroll_financial'],
  tables: [payrollRun],
  legalBasis: 'legal_obligation',
  retention: 'payroll.records',
  export: (ctx, personId) => exportRows(ctx, payrollRun, personId),
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
