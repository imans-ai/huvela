/**
 * Processing Registry declarations of operation group `accounts` of the `pay` area. Spread into the
 * area's `privacy.ts`.
 *
 * - `pay.accounts`: Payment Accounts, Destinations and the requests that change them, with unmasked
 *   details under `payroll_restricted`. Basis: the contract. Retention `payroll.records`.
 */
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { eraseAccounts, exportAccounts } from '../recurring/privacy-handlers';
import { payAccount, payAccountRequest, payDestination } from './schema';

export const privacy = [
  {
    activity: 'pay.accounts',
    purposeKey: 'huvela.pay.accounts.privacy.accounts',
    dataClasses: ['payroll_financial', 'payroll_restricted', 'directory'],
    tables: [payAccount, payDestination, payAccountRequest],
    legalBasis: 'contract',
    retention: 'payroll.records',
    export: (ctx: OperationContext, personId: Id) => exportAccounts(ctx, personId),
    erase: (ctx: OperationContext, personId: Id, scope: ErasureScope) => eraseAccounts(ctx, personId, scope),
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
