/**
 * Currencies and their exponents (ISO 4217 minor units). The exponent is data, never an
 * assumption of two (ADR 0013): the yen has none, the Kuwaiti dinar three.
 */
import { HuvelaError } from '../../errors';

/** Minor-unit exponents of the currencies Huvela knows, from ISO 4217. */
const EXPONENTS: Readonly<Record<string, number>> = {
  AED: 2, ARS: 2, AUD: 2, BHD: 3, BOB: 2, BRL: 2, CAD: 2, CHF: 2, CLF: 4, CLP: 0, CNY: 2, COP: 2,
  CZK: 2, DKK: 2, EUR: 2, GBP: 2, HKD: 2, HUF: 2, IDR: 2, ILS: 2, INR: 2, IQD: 3, ISK: 0, JOD: 3,
  JPY: 0, KRW: 0, KWD: 3, LYD: 3, MXN: 2, NOK: 2, NZD: 2, OMR: 3, PEN: 2, PHP: 2, PLN: 2, PYG: 0,
  RON: 2, SEK: 2, SGD: 2, THB: 2, TND: 3, TRY: 2, TWD: 2, UGX: 0, USD: 2, UYI: 0, UYU: 2, UYW: 4,
  VND: 0, XAF: 0, XOF: 0, ZAR: 2,
};

declare const currencyCodeBrand: unique symbol;
/** An ISO 4217 alphabetic code Huvela knows. */
export type CurrencyCode = string & { readonly [currencyCodeBrand]: true };

export interface Currency {
  readonly code: CurrencyCode;
  /** Decimal places of the minor unit: 2 for BRL (centavos), 0 for JPY, 3 for KWD. */
  readonly exponent: number;
}

const cache = new Map<string, Currency>();

/** The currency of an ISO 4217 code, or `invalid_input` for a code Huvela does not know. */
export function currency(code: string): Currency {
  const known = cache.get(code);
  if (known) return known;
  const exponent = Object.hasOwn(EXPONENTS, code) ? EXPONENTS[code] : undefined;
  if (exponent === undefined) {
    throw new HuvelaError('invalid_input', { message: `Unknown currency: ${code}`, details: { expected: 'currency' } });
  }
  const value = Object.freeze({ code: code as CurrencyCode, exponent });
  cache.set(code, value);
  return value;
}

/** Every currency code Huvela knows, in alphabetical order. */
export const CURRENCY_CODES = Object.freeze(Object.keys(EXPONENTS).sort()) as readonly CurrencyCode[];
