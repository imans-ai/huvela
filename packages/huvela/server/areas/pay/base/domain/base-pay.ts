/**
 * Base pay and Pay Schedules as pure rules. No I/O: the fact group, the schedule commands and the
 * import sheet call these with what they read.
 *
 * - A base pay value is absolute: an amount in the Legal Entity's currency (none, and only none,
 *   for `variable_only`), a Pay Unit, a description for the units that need one and the Pay
 *   Schedule the relationship belongs to. Annual and FTE-normalised amounts are never stored.
 * - A Pay Schedule generates Pay Periods from its frequency and anchor; the payment date and the
 *   cut-off are rules of the schedule, not dates typed per period.
 *
 * Huvela computes no gross-to-net, tax or net figure from any of this (ADR 0050).
 */
import { Money } from '../../../../kernel/quantities';
import { LocalDate } from '../../../../kernel/time';

export const PAY_UNITS = ['hourly', 'daily', 'weekly', 'fortnightly', 'monthly', 'annual', 'per_unit', 'variable_only'] as const;
export type PayUnit = (typeof PAY_UNITS)[number];

/** Units whose meaning is not given by their name: the row says what is paid. */
export const DESCRIBED_UNITS: readonly PayUnit[] = ['per_unit', 'variable_only'];

export const SCHEDULE_FREQUENCIES = ['monthly', 'semimonthly', 'biweekly', 'weekly'] as const;
export type ScheduleFrequency = (typeof SCHEDULE_FREQUENCIES)[number];

/**
 * When a period's pay is due: on the period's last day, a number of calendar days after it, or on
 * a day of the following month (monthly and semimonthly schedules).
 */
export const PAYMENT_RULES = ['period_end', 'days_after_period_end', 'day_of_next_month'] as const;
export type PaymentRule = (typeof PAYMENT_RULES)[number];

/** A base pay value as a Movement, an import row or a form proposes it. */
export interface BasePayInput {
  /** A decimal text (`"4200.00"`) or `{ amount, currency }`; `null` for `variable_only`. */
  readonly amount?: string | number | { readonly amount: string; readonly currency: string } | null;
  readonly payUnit?: string | null;
  readonly unitDescription?: string | null;
  /** The Pay Schedule; when left out, the Legal Entity's default schedule. */
  readonly payScheduleId?: string | null;
  readonly packData?: Readonly<Record<string, unknown>> | null;
}

/** An issue of a proposed value: the field and the copy key. */
export interface BasePayIssue {
  readonly field: readonly string[];
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

/** The shaped value before the schedule is resolved. */
export interface ShapedBasePay {
  readonly amount: string | null;
  readonly currency: string | null;
  readonly payUnit: PayUnit;
  readonly unitDescription: string | null;
  readonly payScheduleId: string | null;
  readonly packData: Readonly<Record<string, unknown>>;
}

const KEY = 'huvela.pay.base.errors';
const AMOUNT = /^\d{1,12}(?:\.\d{1,4})?$/;

const isPayUnit = (value: unknown): value is PayUnit => typeof value === 'string' && (PAY_UNITS as readonly string[]).includes(value);

/** The amount as an exact decimal text and its currency, or an issue. */
function amountOf(raw: BasePayInput['amount'], currency: string, issues: BasePayIssue[]): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const given = typeof raw === 'object' ? raw : { amount: String(raw), currency };
  if (given.currency !== currency) {
    issues.push({ field: ['amount'], labelKey: `${KEY}.currency`, params: { currency } });
    return null;
  }
  const text = String(given.amount).trim().replace(',', '.');
  if (!AMOUNT.test(text)) {
    issues.push({ field: ['amount'], labelKey: `${KEY}.amount_format` });
    return null;
  }
  const money = Money.parse(text, currency);
  if (!money.isPositive()) {
    issues.push({ field: ['amount'], labelKey: `${KEY}.amount_positive` });
    return null;
  }
  return money.toDecimalString();
}

/**
 * Shapes a proposed base pay value: the unit among those the pack allows, the amount present if and
 * only if the unit is not `variable_only`, in the Legal Entity's currency, and a description for
 * `per_unit` and `variable_only`.
 */
export function shapeBasePay(input: { proposed: unknown; currency: string; allowedUnits: readonly PayUnit[]; before: ShapedBasePay | null }): { value: ShapedBasePay; issues: BasePayIssue[] } {
  const proposed = (input.proposed && typeof input.proposed === 'object' ? input.proposed : {}) as BasePayInput;
  const issues: BasePayIssue[] = [];
  const unit = proposed.payUnit ?? input.before?.payUnit ?? null;
  let payUnit: PayUnit = 'monthly';
  if (!isPayUnit(unit)) issues.push({ field: ['payUnit'], labelKey: `${KEY}.pay_unit` });
  else if (!input.allowedUnits.includes(unit)) issues.push({ field: ['payUnit'], labelKey: `${KEY}.pay_unit_not_allowed` });
  else payUnit = unit;
  const amount = amountOf(proposed.amount, input.currency, issues);
  if (payUnit === 'variable_only' && amount !== null) issues.push({ field: ['amount'], labelKey: `${KEY}.amount_for_variable_only` });
  if (payUnit !== 'variable_only' && amount === null && !issues.some(issue => issue.field[0] === 'amount')) {
    issues.push({ field: ['amount'], labelKey: `${KEY}.amount_required` });
  }
  const description = (proposed.unitDescription ?? '').trim().slice(0, 200);
  if (DESCRIBED_UNITS.includes(payUnit) && description.length === 0) issues.push({ field: ['unitDescription'], labelKey: `${KEY}.unit_description_required` });
  return {
    value: {
      amount: payUnit === 'variable_only' ? null : amount,
      currency: payUnit === 'variable_only' ? null : input.currency,
      payUnit,
      unitDescription: description.length === 0 ? null : description,
      payScheduleId: proposed.payScheduleId ?? input.before?.payScheduleId ?? null,
      packData: proposed.packData ?? input.before?.packData ?? {},
    },
    issues,
  };
}

/**
 * Whether the proposed amount is lower than the one in force, comparing like with like (same unit
 * and currency). A decrease needs a reason of class `demotion`, `collective_adjustment` or
 * `adjustment`; the Movement carries the reason, so the caller decides with this answer.
 */
export function isDecrease(before: ShapedBasePay | null, after: ShapedBasePay): boolean {
  if (!before || before.amount === null || after.amount === null) return false;
  if (before.payUnit !== after.payUnit || before.currency !== after.currency || after.currency === null) return false;
  return Money.parse(after.amount, after.currency).compare(Money.parse(before.amount, after.currency)) < 0;
}

/** The reason classes that allow a decrease of base pay. */
export const DECREASE_REASON_CLASSES = ['demotion', 'collective_adjustment', 'adjustment'] as const;

// ---------------------------------------------------------------------------------------------
// Pay Schedules and Pay Periods

/** A schedule's rules as the period generator needs them. */
export interface ScheduleRules {
  readonly frequency: ScheduleFrequency;
  /** The first day of one period: weekly and biweekly periods count from it; monthly ones ignore its day. */
  readonly anchorDate: LocalDate;
  readonly paymentRule: PaymentRule;
  /** Days after the period's end (`days_after_period_end`) or the day of the next month (`day_of_next_month`). */
  readonly paymentOffset: number;
  /** Inputs close this many days before the period's last day (0: on the last day). */
  readonly cutOffDays: number;
}

/** One Pay Period: an earnings interval, its cut-off for inputs and its payment date. */
export interface PayPeriod {
  /** `2026-11` for a month, `2026-11-a` and `-b` for half months, the first day for weeks. */
  readonly key: string;
  readonly from: LocalDate;
  /** The last day, inclusive. */
  readonly to: LocalDate;
  readonly cutOff: LocalDate;
  readonly paymentDate: LocalDate;
}

const pad = (value: number) => String(value).padStart(2, '0');

function paymentDateOf(rules: ScheduleRules, to: LocalDate): LocalDate {
  if (rules.paymentRule === 'period_end') return to;
  if (rules.paymentRule === 'days_after_period_end') return LocalDate.addDays(to, rules.paymentOffset);
  const next = LocalDate.addDays(to, 1);
  const { year, month } = LocalDate.parts(next);
  return LocalDate.of(year, month, Math.min(Math.max(rules.paymentOffset, 1), LocalDate.daysInMonth(year, month)));
}

function period(rules: ScheduleRules, key: string, from: LocalDate, to: LocalDate): PayPeriod {
  return { key, from, to, cutOff: LocalDate.addDays(to, -Math.max(rules.cutOffDays, 0)), paymentDate: paymentDateOf(rules, to) };
}

/** The period that contains `date`. */
export function periodContaining(rules: ScheduleRules, date: LocalDate): PayPeriod {
  const { year, month, day } = LocalDate.parts(date);
  if (rules.frequency === 'monthly') {
    return period(rules, `${year}-${pad(month)}`, LocalDate.startOfMonth(date), LocalDate.endOfMonth(date));
  }
  if (rules.frequency === 'semimonthly') {
    const first = day <= 15;
    const from = LocalDate.of(year, month, first ? 1 : 16);
    const to = first ? LocalDate.of(year, month, 15) : LocalDate.endOfMonth(date);
    return period(rules, `${year}-${pad(month)}-${first ? 'a' : 'b'}`, from, to);
  }
  const length = rules.frequency === 'weekly' ? 7 : 14;
  const offset = LocalDate.daysBetween(rules.anchorDate, date);
  const index = Math.floor(offset / length);
  const from = LocalDate.addDays(rules.anchorDate, index * length);
  return period(rules, from, from, LocalDate.addDays(from, length - 1));
}

/** The periods that overlap `[from, to]`, in order; at most `limit` of them. */
export function periodsBetween(rules: ScheduleRules, from: LocalDate, to: LocalDate, limit = 60): PayPeriod[] {
  const out: PayPeriod[] = [];
  let current = periodContaining(rules, from);
  while (LocalDate.compare(current.from, to) <= 0 && out.length < limit) {
    out.push(current);
    current = periodContaining(rules, LocalDate.addDays(current.to, 1));
  }
  return out;
}
