/**
 * Server entry point of the `quantities` kernel module: Money, Rate, Ratio and Duration, with
 * exact arithmetic and rounding only through a declared Rounding Policy (ADR 0013).
 *
 * The module's only public surface (ADR 0010). It is a pure kernel module: domain code anywhere
 * may use it. What it hides: the arithmetic (exact rationals on bigints, in-house until the
 * upstream catalog admits a decimal library; adopting one changes no caller).
 *
 * - Money: `Money.parse("1234.50", "BRL")`, `plus`, `minus`, `times(rate | ratio)`, `allocate`,
 *   `compare`, `round(policy)`, `roundAt(point, policy)`, `toDecimalString()`; on the wire
 *   `{ amount, currency }` (`Money.schema`, `toJSON`).
 * - Rate: a fraction (`Rate.parse("0.075")`, `Rate.percent("7.5")`); on the wire its decimal string.
 * - Ratio: an exact quotient of integers (`Ratio.of(7, 30)`).
 * - Duration: whole seconds (`Duration.of({ minutes: 52, seconds: 30 })`); on the wire a number.
 *
 * No value is built from a JavaScript number with a fraction except through `fromFloat`, which
 * names the scale.
 */
export { CURRENCY_CODES, currency } from './domain/currency';
export type { Currency, CurrencyCode } from './domain/currency';
export { Duration } from './domain/duration';
export { Rate, Ratio } from './domain/factors';
export { Money } from './domain/money';
export type { MoneyJson } from './domain/money';
export { ROUNDING_MODES } from './domain/rational';
export type { RoundingMode } from './domain/rational';
export { roundingPolicy } from './domain/rounding';
export type { RoundingPolicy } from './domain/rounding';
