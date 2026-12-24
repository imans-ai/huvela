/**
 * Ports declared by operation group `accounts` of the `pay` area (the payment
 * schemes of `pay.statutory`). Re-exported by the area's `ports.ts`, the file Country Packs import.
 *
 * - `pay.paymentSchemes`, a statutory port: the schemes a Payment Account may use in the pack's
 *   countries, the fields of each (so a form is drawn from the answer), and the check of a
 *   scheme's details with the masked label to show. A country whose pack implements none (every
 *   `generic` country) uses the records-only schemes: an IBAN or a free reference.
 *
 * Declared as its own port rather than as more members of `pay.statutory`, so that a pack may serve
 * one without the other.
 */
import { definePort } from '../../../kernel/country';
import type { SchemeCheck, SchemeDescription } from './domain/accounts';

export type { AccountIssue, SchemeCheck, SchemeDescription, SchemeField } from './domain/accounts';
export { maskTail } from './domain/accounts';

export interface PaymentSchemesPort {
  /** The schemes, in the order a form offers them. */
  readonly schemes: readonly SchemeDescription[];
  /** Shapes and checks a scheme's details; pure. */
  check(scheme: string, details: Readonly<Record<string, unknown>>): SchemeCheck;
}

export const paymentSchemesPort = definePort<PaymentSchemesPort>({
  name: 'pay.paymentSchemes',
  statutory: true,
  labelKey: 'huvela.pay.accounts.ports.payment_schemes',
});
