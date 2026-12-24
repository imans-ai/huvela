/**
 * Processing Registry declarations of operation group `authorisations` of the `pay` area. Spread
 * into the area's `privacy.ts`.
 *
 * - `pay.authorisations`: Deduction Authorisations and Payees: basis, state and limit
 *   `payroll_financial`; court orders, Payees, loan contracts and the reasons of advances
 *   `payroll_restricted`. Basis: legal obligation. Retention `payroll.records` after the end of the
 *   deduction. A Deduction Authorisation is not a privacy consent. The export names a Payee and
 *   leaves its account out (a third party's data).
 * - `pay.oppositions`: Opposition Records (`protected`), kept to honour and prove the right.
 *   Basis: legal obligation. Retention `payroll.records`.
 */
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { eraseAuthorisations, eraseOppositions, exportAuthorisations, exportOppositions } from '../recurring/privacy-handlers';
import { payAuthorisation, payOpposition, payPayee } from './schema';

export const privacy = [
  {
    activity: 'pay.authorisations',
    purposeKey: 'huvela.pay.authorisations.privacy.authorisations',
    dataClasses: ['payroll_financial', 'payroll_restricted'],
    tables: [payAuthorisation, payPayee],
    legalBasis: 'legal_obligation',
    retention: 'payroll.records',
    export: (ctx: OperationContext, personId: Id) => exportAuthorisations(ctx, personId),
    erase: (ctx: OperationContext, personId: Id, scope: ErasureScope) => eraseAuthorisations(ctx, personId, scope),
  },
  {
    activity: 'pay.oppositions',
    purposeKey: 'huvela.pay.authorisations.privacy.oppositions',
    dataClasses: ['protected'],
    tables: [payOpposition],
    legalBasis: 'legal_obligation',
    retention: 'payroll.records',
    export: (ctx: OperationContext, personId: Id) => exportOppositions(ctx, personId),
    erase: (ctx: OperationContext, personId: Id, scope: ErasureScope) => eraseOppositions(ctx, personId, scope),
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
