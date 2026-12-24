/**
 * Rule Parameter values (ADR 0005, ADR 0013): the closed set of types a Rule Parameter may have,
 * the units each type allows, the wire form of a value and how two values of one type compare.
 *
 * - `rate`: a fraction as a decimal string (`"0.5"` is 50%), compared exactly.
 * - `integer`: a whole number of a unit (`month`, `week`, `day`, `count`), never negative.
 * - `duration`: whole seconds, never negative.
 * - `boolean`.
 * - `money`: `{ amount, currency, unit }`, an exact non-negative decimal amount in a known ISO 4217
 *   currency, per a money unit (`per_month`, `per_hour`, `once`…). The parameter declares the unit
 *   it is usually stated in; a value carries its own, because a clause may state a monthly floor
 *   per hour. Two amounts compare only in the same currency and unit: anything else is not
 *   comparable (`null`), and the resolver answers `needs_review`. Nothing here converts.
 * - `date`: a calendar date, `YYYY-MM-DD`.
 * - `month_day`: a day of the year that recurs, `MM-DD` (`05-01` is the 1st of May; `02-29` is
 *   allowed).
 *
 * There is no expression or formula type: a parameter holds one value.
 */
import { HuvelaError } from '../../errors';
import { Money, Rate } from '../../quantities';
import { LocalDate } from '../../time';

export const RULE_VALUE_TYPES = ['rate', 'integer', 'duration', 'boolean', 'money', 'date', 'month_day'] as const;
export type RuleValueType = (typeof RULE_VALUE_TYPES)[number];

/** The units an amount of money is stated per; `once` is a lump sum (a life capital, a fixed readjustment). */
export const MONEY_UNITS = ['per_month', 'per_fortnight', 'per_week', 'per_day', 'per_hour', 'once'] as const;
export type MoneyUnit = (typeof MONEY_UNITS)[number];

export const RULE_UNITS = ['fraction', 'month', 'week', 'day', 'count', 'second', 'none', ...MONEY_UNITS] as const;
export type RuleUnit = (typeof RULE_UNITS)[number];

/** A money value on the wire: `{ amount: "1621.00", currency: "BRL", unit: "per_month" }`. */
export interface MoneyValue {
  readonly amount: string;
  readonly currency: string;
  readonly unit: MoneyUnit;
}

/**
 * A value in its wire form: a decimal string for a rate, a number for an integer or a duration, a
 * boolean, a money object, or a string for a date (`YYYY-MM-DD`) or a month-day (`MM-DD`).
 */
export type RuleValue = string | number | boolean | MoneyValue;

const UNITS_OF: Readonly<Record<RuleValueType, readonly RuleUnit[]>> = {
  rate: ['fraction'],
  integer: ['month', 'week', 'day', 'count'],
  duration: ['second'],
  boolean: ['none'],
  money: MONEY_UNITS,
  date: ['none'],
  month_day: ['none'],
};

/** Whether a unit fits a type (`month` fits `integer`, not `rate`; `per_hour` fits `money`). */
export function unitFits(type: RuleValueType, unit: RuleUnit): boolean {
  return UNITS_OF[type].includes(unit);
}

function refused(type: RuleValueType, raw: unknown): HuvelaError {
  return new HuvelaError('invalid_input', {
    i18nKey: `huvela.rules.errors.value_${type}`,
    message: `rules: ${JSON.stringify(raw)} is not a ${type} value`,
    details: { issues: [{ path: ['value'], code: `value_${type}`, message: `huvela.rules.errors.value_${type}` }] },
  });
}

const MONTH_DAY = /^(\d{2})-(\d{2})$/;
/** Days of each month in a leap year, so that `02-29` is a month-day. */
const MONTH_LENGTHS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function parseMonthDay(raw: string): string | null {
  const match = MONTH_DAY.exec(raw);
  if (!match) return null;
  const month = Number(match[1]);
  const dayOfMonth = Number(match[2]);
  const length = MONTH_LENGTHS[month - 1];
  if (length === undefined || dayOfMonth < 1 || dayOfMonth > length) return null;
  return raw;
}

const isRecord = (raw: unknown): raw is Record<string, unknown> => typeof raw === 'object' && raw !== null && !Array.isArray(raw);

function parseMoney(raw: unknown): MoneyValue | null {
  if (!isRecord(raw)) return null;
  const { amount, currency, unit } = raw;
  if (typeof amount !== 'string' || typeof currency !== 'string' || typeof unit !== 'string') return null;
  if (!(MONEY_UNITS as readonly string[]).includes(unit)) return null;
  let money: Money;
  try {
    money = Money.parse(amount.trim(), currency.trim().toUpperCase());
  }
  catch {
    return null;
  }
  if (money.isNegative()) return null;
  try {
    return { amount: money.toDecimalString(), currency: money.currency.code, unit: unit as MoneyUnit };
  }
  catch {
    return null;
  }
}

/** A value of a type in its normal wire form; anything else is `invalid_input` on the field `value`. */
export function parseRuleValue(type: RuleValueType, raw: unknown): RuleValue {
  switch (type) {
    case 'rate': {
      if (typeof raw !== 'string') throw refused(type, raw);
      let rate: Rate;
      try {
        rate = Rate.parse(raw.trim());
      }
      catch {
        throw refused(type, raw);
      }
      if (rate.compare(Rate.zero) < 0) throw refused(type, raw);
      return rate.toDecimalString();
    }
    case 'integer':
    case 'duration':
      if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 0) throw refused(type, raw);
      return raw;
    case 'boolean':
      if (typeof raw !== 'boolean') throw refused(type, raw);
      return raw;
    case 'money': {
      const money = parseMoney(raw);
      if (!money) throw refused(type, raw);
      return money;
    }
    case 'date': {
      if (typeof raw !== 'string') throw refused(type, raw);
      try {
        return LocalDate.parse(raw.trim());
      }
      catch {
        throw refused(type, raw);
      }
    }
    case 'month_day': {
      const monthDay = typeof raw === 'string' ? parseMonthDay(raw.trim()) : null;
      if (monthDay === null) throw refused(type, raw);
      return monthDay;
    }
  }
}

/** A canonical text of a value, equal for equal values: what a precedence function compares sets of values by. */
export function ruleValueKey(value: RuleValue): string {
  if (typeof value === 'object') return `${value.currency} ${value.amount} ${value.unit}`;
  return String(value);
}

/** Whether two values in normal wire form are the same value. */
export function sameRuleValue(a: RuleValue, b: RuleValue): boolean {
  return ruleValueKey(a) === ruleValueKey(b);
}

/** Whether a value already is in the normal wire form of a type. */
export function isRuleValue(type: RuleValueType, raw: unknown): raw is RuleValue {
  try {
    const parsed = parseRuleValue(type, raw);
    if (typeof parsed === 'object') return isRecord(raw) && sameRuleValue(parsed, raw as unknown as MoneyValue);
    return parsed === raw;
  }
  catch {
    return false;
  }
}

/**
 * Compares two values of one type: rates and money exactly, integers and durations as numbers,
 * `false` before `true`, dates and month-days in calendar order. `null` when the two cannot be
 * compared: money in different currencies or units. Nothing is converted.
 */
export function compareRuleValues(type: RuleValueType, a: RuleValue, b: RuleValue): -1 | 0 | 1 | null {
  if (type === 'rate') return Rate.parse(String(a)).compare(Rate.parse(String(b)));
  if (type === 'money') {
    if (typeof a !== 'object' || typeof b !== 'object') return null;
    if (a.currency !== b.currency || a.unit !== b.unit) return null;
    return Money.parse(a.amount, a.currency).compare(Money.parse(b.amount, b.currency));
  }
  if (type === 'date' || type === 'month_day') {
    const x = String(a);
    const y = String(b);
    if (x === y) return 0;
    return x < y ? -1 : 1;
  }
  const x = Number(a);
  const y = Number(b);
  if (x === y) return 0;
  return x < y ? -1 : 1;
}

/** Whether two values of one type can be compared (always, except money in different currencies or units). */
export function comparableRuleValues(type: RuleValueType, a: RuleValue, b: RuleValue): boolean {
  return compareRuleValues(type, a, b) !== null;
}

/** A value as stored in a text column: its wire form written out (`0.5`, `6`, `true`, `2026-05-01`, money as JSON). */
export function encodeRuleValue(value: RuleValue): string {
  if (typeof value === 'object') return JSON.stringify({ amount: value.amount, currency: value.currency, unit: value.unit });
  return String(value);
}

/** A stored value read back by the parameter's type. */
export function decodeRuleValue(type: RuleValueType, stored: string): RuleValue {
  if (type === 'rate' || type === 'date' || type === 'month_day') return parseRuleValue(type, stored);
  if (type === 'boolean') return parseRuleValue(type, ({ true: true, false: false } as Record<string, boolean>)[stored] ?? stored);
  if (type === 'money') return parseRuleValue(type, JSON.parse(stored) as unknown);
  return parseRuleValue(type, Number(stored));
}
