/**
 * Which payment schemes serve a Legal Entity's country on a date: the pack's `pay.paymentSchemes`,
 * or, for a country whose pack implements none, the records-only schemes (an IBAN or a free
 * reference). Used by Payment Accounts and by Payees.
 */
import { HuvelaError } from '../../../kernel/errors';
import { portFor } from '../../../kernel/country';
import type { LocalDate } from '../../../kernel/time';
import { RECORDS_ONLY_DESCRIPTIONS, type SchemeCheck, type SchemeDescription, checkRecordsOnly } from './domain/accounts';
import { type PaymentSchemesPort, paymentSchemesPort } from './ports';

const RECORDS_ONLY: PaymentSchemesPort = Object.freeze({
  schemes: RECORDS_ONLY_DESCRIPTIONS,
  check: checkRecordsOnly,
});

/** The serving schemes and whether the country is served records only. */
export function schemesFor(country: string, date: LocalDate): { readonly port: PaymentSchemesPort; readonly recordsOnly: boolean } {
  try {
    return { port: portFor({ country }, paymentSchemesPort, date), recordsOnly: false };
  }
  catch (error) {
    if (error instanceof HuvelaError && error.code === 'unsupported') return { port: RECORDS_ONLY, recordsOnly: true };
    throw error;
  }
}

/** Checks a scheme's details for a country on a date; an unknown scheme is an issue on `scheme`. */
export function checkSchemeDetails(country: string, date: LocalDate, scheme: string, details: Readonly<Record<string, unknown>>): { readonly check: SchemeCheck; readonly schemes: readonly SchemeDescription[] } {
  const { port } = schemesFor(country, date);
  if (!port.schemes.some(item => item.code === scheme)) {
    return { check: { details: {}, masked: '', issues: [{ field: ['scheme'], labelKey: 'huvela.pay.accounts.errors.scheme' }] }, schemes: port.schemes };
  }
  return { check: port.check(scheme, details), schemes: port.schemes };
}
