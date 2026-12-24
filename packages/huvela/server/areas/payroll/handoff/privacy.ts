/**
 * Processing Registry declarations of operation group `handoff` of the `payroll` area:
 * `payroll.handoff`, sharing the run's inputs with the external processor: the rendered packages,
 * their dispatch and refusal notes (`payroll_financial`), kept under `payroll.records` as Evidence.
 * They are about a run, not a Person (a Person's own lines are exported by `payroll.inputs`), so
 * there is nothing to export or erase per Person; every download of a package is access-logged.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { payrollDispatch, payrollPackage, payrollRefusal } from './schema';

export const privacy = [
  {
    activity: 'payroll.handoff',
    purposeKey: 'huvela.payroll.privacy.handoff',
    dataClasses: ['payroll_financial'],
    tables: [payrollPackage, payrollDispatch, payrollRefusal],
    legalBasis: 'legal_obligation',
    retention: 'payroll.records',
    export: async () => [],
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
