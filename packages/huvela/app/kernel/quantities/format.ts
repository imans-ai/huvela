/**
 * Formatting money, rates and durations for people, in a locale. Pure functions over the wire
 * forms the screens API sends (ADR 0013): money `{ amount: "1234.50", currency: "BRL" }`, a rate
 * as its decimal fraction `"0.075"`, a duration as whole seconds. Decimal strings go to `Intl`
 * as strings, so no amount ever passes through a binary float.
 *
 * Client code never imports server code (ADR 0010): these types describe the wire contract and
 * are declared here, not shared with the server's `quantities` module.
 */

/** Money as the screens API sends it. */
export interface MoneyValue {
  amount: string;
  currency: string;
}

/** `Intl` formats a decimal string exactly (ECMA-402 `Intl.MathematicalValue`). */
type DecimalText = `${number}`;

const DECIMAL = /^-?\d+(?:\.(\d+))?$/;

function decimalPlaces(text: string): number {
  const match = DECIMAL.exec(text);
  if (!match) throw new RangeError(`Not a decimal string: ${text}`);
  return match[1]?.length ?? 0;
}

/**
 * `R$ 1.234,50` in `pt-BR`. Shows at least the currency's minor-unit places and every place the
 * amount has, so an amount stored with more precision is never rounded on screen.
 */
export function formatMoney(value: MoneyValue, locale: string, options: { currencyDisplay?: 'symbol' | 'narrowSymbol' | 'code' | 'name' } = {}): string {
  const base = { style: 'currency', currency: value.currency, currencyDisplay: options.currencyDisplay ?? 'symbol' } as const;
  const minor = new Intl.NumberFormat(locale, base).resolvedOptions().maximumFractionDigits ?? 2;
  const places = Math.max(minor, decimalPlaces(value.amount));
  return new Intl.NumberFormat(locale, { ...base, minimumFractionDigits: minor, maximumFractionDigits: places })
    .format(value.amount as DecimalText);
}

/** A fraction as a percentage with all its places: `"0.075"` is `7,5%` in `pt-BR`. */
export function formatRate(fraction: string, locale: string): string {
  const places = Math.max(0, decimalPlaces(fraction) - 2);
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: Math.min(places, 20) })
    .format(fraction as DecimalText);
}

/**
 * Whole seconds as hours, minutes and seconds, leaving out zero parts: 3150 is `52 min 30 s`
 * (the exact form depends on the locale). Days and months are never derived from hours.
 */
export function formatDuration(seconds: number, locale: string, options: { unitDisplay?: 'long' | 'short' | 'narrow' } = {}): string {
  if (!Number.isSafeInteger(seconds)) throw new RangeError(`A duration is whole seconds, not ${seconds}`);
  const unitDisplay = options.unitDisplay ?? 'short';
  const magnitude = Math.abs(seconds);
  const parts = ([['hour', Math.floor(magnitude / 3600)], ['minute', Math.floor(magnitude / 60) % 60], ['second', magnitude % 60]] as const)
    .filter(([, amount]) => amount > 0);
  if (parts.length === 0) return new Intl.NumberFormat(locale, { style: 'unit', unit: 'minute', unitDisplay }).format(0);
  const text = parts.map(([unit, amount]) => new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay }).format(amount));
  const joined = new Intl.ListFormat(locale, { type: 'unit', style: unitDisplay }).format(text);
  return seconds < 0 ? `-${joined}` : joined;
}
