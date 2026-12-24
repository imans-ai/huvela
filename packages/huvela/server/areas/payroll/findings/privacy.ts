/**
 * Processing Registry declarations of operation group `findings` of the `payroll` area:
 * `payroll.finding_waivers`, the waivers of findings about a person with their reasons
 * (`payroll_financial`); legal obligation; kept under `payroll.records`. A waiver is Evidence of
 * the run's review and immutable, so the activity has no erase handler: it is never proposed for
 * disposal person by person.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { exportRows } from '../runs/privacy-handlers';
import { payrollFindingWaiver } from './schema';

export const privacy = [
  {
    activity: 'payroll.finding_waivers',
    purposeKey: 'huvela.payroll.privacy.finding_waivers',
    dataClasses: ['payroll_financial'],
    tables: [payrollFindingWaiver],
    legalBasis: 'legal_obligation',
    retention: 'payroll.records',
    export: (ctx: OperationContext, personId: Id) => exportRows(ctx, payrollFindingWaiver, personId),
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
