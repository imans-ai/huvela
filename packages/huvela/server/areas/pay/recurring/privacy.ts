/**
 * Processing Registry declarations of operation group `recurring` of the `pay` area. Spread into
 * the area's `privacy.ts`.
 *
 * - `pay.recurring`: Recurring Pay Elements and their terms: the line and its amount
 *   `payroll_financial`, the decision a command line executes (a court order's number, a loan
 *   contract) `payroll_restricted`. Basis: legal obligation (the contractual ones rest on the
 *   contract as well; the strictest default is kept). Retention `payroll.records`, counted from the
 *   end of the last relationship with the Legal Entity.
 */
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { eraseRecurring, exportRecurring } from './privacy-handlers';
import { payRecurringElement, payRecurringTerms } from './schema';

export const privacy = [
  {
    activity: 'pay.recurring',
    purposeKey: 'huvela.pay.recurring.privacy.recurring',
    dataClasses: ['payroll_financial', 'payroll_restricted', 'directory'],
    tables: [payRecurringElement, payRecurringTerms],
    legalBasis: 'legal_obligation',
    retention: 'payroll.records',
    export: (ctx: OperationContext, personId: Id) => exportRecurring(ctx, personId),
    erase: (ctx: OperationContext, personId: Id, scope: ErasureScope) => eraseRecurring(ctx, personId, scope),
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
