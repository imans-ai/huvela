/**
 * The recurring pay records as a screen shows them for one Person, each part through the
 * access module with its own classes, so a viewer sees exactly the parts their rule covers:
 *
 * - `payRecordsOf`: the Person Record's Pay tab (`huvela.pay.view`, a Grant): recurring lines,
 *   Deduction Authorisations (when the Grant carries `payroll_restricted`), the payment
 *   destinations and requests, the Tax Profile and declarations, the Tax Allocation overrides.
 * - `myPayRecords`: "My pay" (`huvela.pay.view_own`, the self rule): the person's own lines and
 *   authorisations (never a Payee's account), destinations and requests (with the schemes to ask
 *   with), declarations and Opposition Records. A user linked to no Person gets `linked: false`.
 */
import { linkedPersonOf } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type PaymentView, myPaymentAccount, paymentOf } from '../accounts/accounts';
import { type AuthorisationView, type OppositionView, authorisationViews, oppositionViews } from '../authorisations/authorisations';
import { overridesOf } from '../employer/employer';
import { type TaxView, myTax, taxOf } from '../tax/tax';
import { PAY_VIEW, PAY_VIEW_OWN } from './kinds';
import { type RecurringView, myRecurring, recurringOf } from './recurring';

export interface PayRecordsView {
  readonly personId: Id;
  readonly recurring: readonly RecurringView[];
  readonly authorisations: readonly AuthorisationView[];
  readonly payment: PaymentView;
  readonly tax: TaxView;
  readonly overrides: readonly { readonly id: Id; readonly relationshipId: Id; readonly from: string; readonly to: string | null; readonly allocationId: Id | null }[];
}

/** A part the viewer's rule does not reach at all is empty, never an error. */
async function orEmpty<T>(ctx: OperationContext, read: () => Promise<T>, empty: T): Promise<T> {
  try {
    return await read();
  }
  catch (error) {
    if (error && typeof error === 'object' && 'code' in error && (error.code === 'no_access' || error.code === 'no_permission')) return empty;
    throw error;
  }
}

const EMPTY_TAX: TaxView = { profiles: [], declarations: [], hidden: [] };
const EMPTY_PAYMENT: PaymentView = { relationships: [], requests: [] };

export const payRecordsOf = defineQuery('pay.payRecordsOf', async (ctx, input: { personId: Id }): Promise<PayRecordsView> => ({
  personId: input.personId,
  recurring: await recurringOf(ctx, input.personId),
  authorisations: ctx.can('huvela.payroll_restricted.read') ? await orEmpty(ctx, () => authorisationViews(ctx, { personId: input.personId, capability: PAY_VIEW, selfOnly: false }), []) : [],
  payment: await orEmpty(ctx, () => paymentOf(ctx, input.personId), EMPTY_PAYMENT),
  tax: await orEmpty(ctx, () => taxOf(ctx, input.personId), EMPTY_TAX),
  overrides: await orEmpty(ctx, () => overridesOf(ctx, input.personId), []),
}));

export interface MyPayRecordsView {
  readonly linked: boolean;
  readonly recurring: readonly RecurringView[];
  readonly authorisations: readonly AuthorisationView[];
  readonly oppositions: readonly OppositionView[];
  readonly payment: PaymentView;
  readonly tax: TaxView;
}

export const myPayRecords = defineQuery('pay.myPayRecords', async (ctx, _input: Record<string, never>): Promise<MyPayRecordsView> => {
  const personId = await linkedPersonOf(ctx);
  if (!personId) return { linked: false, recurring: [], authorisations: [], oppositions: [], payment: EMPTY_PAYMENT, tax: EMPTY_TAX };
  const authorisations = await orEmpty(ctx, () => authorisationViews(ctx, { personId, capability: PAY_VIEW_OWN, selfOnly: true }), []);
  return {
    linked: true,
    recurring: (await myRecurring(ctx)) ?? [],
    // A Payee is a third party: its account never reaches the worker, not even masked.
    authorisations: authorisations.map(item => ({ ...item, payee: item.payee ? { name: item.payee.name, identifier: null, masked: null } : null })),
    oppositions: await orEmpty(ctx, () => oppositionViews(ctx, { personId, capability: PAY_VIEW_OWN, selfOnly: true }), []),
    payment: (await myPaymentAccount(ctx)) ?? EMPTY_PAYMENT,
    tax: (await myTax(ctx)) ?? EMPTY_TAX,
  };
});
