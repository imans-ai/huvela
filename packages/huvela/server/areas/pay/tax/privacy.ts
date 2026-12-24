/**
 * Processing Registry declarations of operation group `tax` of the `pay` area. Spread into the
 * area's `privacy.ts`.
 *
 * - `pay.tax`: Tax Profiles and Pay Declarations of a relationship, `payroll_financial`. Basis:
 *   legal obligation. Retention `payroll.records`. The handlers also cover the `employer` group's
 *   per-relationship Tax Allocation, declared there.
 */
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { eraseTax, exportTax } from '../recurring/privacy-handlers';
import { payDeclaration, payTaxProfile } from './schema';

export const privacy = [
  {
    activity: 'pay.tax',
    purposeKey: 'huvela.pay.tax.privacy.tax',
    dataClasses: ['payroll_financial', 'directory'],
    tables: [payTaxProfile, payDeclaration],
    legalBasis: 'legal_obligation',
    retention: 'payroll.records',
    export: (ctx: OperationContext, personId: Id) => exportTax(ctx, personId),
    erase: (ctx: OperationContext, personId: Id, scope: ErasureScope) => eraseTax(ctx, personId, scope),
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
