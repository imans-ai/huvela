/**
 * Processing Registry declarations of operation group `inputs` of the `payroll` area:
 * `payroll.inputs`, the entries, Input Facts and Input Lines of runs, Data Class
 * `payroll_financial`; legal obligation; kept under `payroll.records` (the log's `payroll_record`).
 * Input Facts from time and time off carry absence categories only, never a diagnosis. Export
 * returns every row about the Person; erase deletes one Legal Entity's.
 */
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { eraseRows, exportRows } from '../runs/privacy-handlers';
import { payrollEntry, payrollInputFact, payrollInputLine } from './schema';

export const privacy = [
  {
    activity: 'payroll.inputs',
    purposeKey: 'huvela.payroll.privacy.inputs',
    dataClasses: ['payroll_financial'],
    tables: [payrollEntry, payrollInputFact, payrollInputLine],
    legalBasis: 'legal_obligation',
    retention: 'payroll.records',
    export: async (ctx: OperationContext, personId: Id) => ({
      entries: await exportRows(ctx, payrollEntry, personId),
      facts: await exportRows(ctx, payrollInputFact, personId),
      lines: await exportRows(ctx, payrollInputLine, personId),
    }),
    erase: async (ctx: OperationContext, personId: Id, scope: ErasureScope) => {
      await eraseRows(ctx, payrollInputLine, personId, scope);
      await eraseRows(ctx, payrollInputFact, personId, scope);
      await eraseRows(ctx, payrollEntry, personId, scope);
    },
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
