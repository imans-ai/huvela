/**
 * Leave Policies (ADR 0031): a customer rule built only from a closed set of methods, never an
 * expression. This file is the pure part: validating the rules, the cycles they run in, and the
 * entries a cycle generates, each with a stable step key so that posting is idempotent and a new
 * policy version reconciles the open cycle instead of posting twice.
 *
 * - `front_loaded`: the cycle's quantity is granted on its first day (or when the waiting period
 *   ends), prorated for a relationship that starts or ends inside the cycle.
 * - `periodic`: the cycle's quantity accrues in equal steps at the end of each month or quarter,
 *   each step prorated by the days employed and not paused.
 * - `per_hours_worked`: a rate per hour worked, posted at the end of each month from the hours the
 *   work-pattern port reports; a month whose hours are unknown posts nothing and is reported.
 * - `manual`: nothing is generated; lots come from opening balances and adjustments.
 *
 * Seniority tiers add to the cycle's quantity; carry-over moves what is left at the cycle's end, up
 * to a cap, into a lot that expires after a number of months; the rest expires.
 */
import { LocalDate } from '../../../../kernel/time';
import { Quantity, ROUNDINGS, type Rounding } from './quantity';
import { UNITS, type Unit } from './units';

export const POLICY_METHODS = ['front_loaded', 'periodic', 'per_hours_worked', 'manual'] as const;
export type PolicyMethod = (typeof POLICY_METHODS)[number];

export const ACCRUAL_FREQUENCIES = ['monthly', 'quarterly'] as const;
export type AccrualFrequency = (typeof ACCRUAL_FREQUENCIES)[number];

export const CYCLE_ANCHORS = ['calendar_date', 'hire_anniversary'] as const;
export type CycleAnchor = (typeof CYCLE_ANCHORS)[number];

export interface SeniorityTier {
  /** Whole years of service at the cycle's start from which the tier applies. */
  readonly afterYears: number;
  /** Added to the cycle's quantity. */
  readonly extra: Quantity;
}

export interface CarryOver {
  /** The most that moves to the next cycle; `null`: everything. `"0"` is the same as no carry-over. */
  readonly cap: Quantity | null;
  /** Months after the cycle's end at which the carried quantity expires; `null`: it never expires. */
  readonly expiresAfterMonths: number | null;
}

/** A policy version's rules: the closed set of methods and options. */
export interface PolicyRules {
  readonly method: PolicyMethod;
  readonly unit: Unit;
  /** The quantity of a whole cycle (`front_loaded`, `periodic`); `null` for the other methods. */
  readonly quantity: Quantity | null;
  /** `per_hours_worked`: the quantity earned per hour worked, as a decimal (`"0.1207"`). */
  readonly ratePerHour: string | null;
  /** `periodic`: how often it accrues. */
  readonly frequency: AccrualFrequency | null;
  readonly rounding: { readonly step: Quantity; readonly mode: Rounding };
  readonly cycle: { readonly anchor: CycleAnchor; readonly month: number; readonly day: number };
  /** Whether a relationship that starts or ends inside a cycle gets its share only. */
  readonly prorate: boolean;
  readonly seniorityTiers: readonly SeniorityTier[];
  readonly carryOver: CarryOver | null;
  /** How far below zero a balance may go when a request is approved (`"0"`: never). */
  readonly negativeLimit: Quantity;
  /** Days after the start before the entitlement can be used. */
  readonly waitingDays: number;
  /** Absence categories whose days pause accrual (`periodic`). */
  readonly pausingCategories: readonly string[];
}

/** Problems of a policy's rules, as copy-key suffixes with the field they are about. */
export function policyProblems(rules: PolicyRules): { field: string; code: string }[] {
  const problems: { field: string; code: string }[] = [];
  const add = (field: string, code: string) => problems.push({ field, code });
  if (!POLICY_METHODS.includes(rules.method)) add('method', 'unknown_method');
  if (!UNITS.includes(rules.unit)) add('unit', 'unknown_unit');
  if (rules.method === 'front_loaded' || rules.method === 'periodic') {
    if (rules.quantity === null || !Quantity.isPositive(rules.quantity)) add('quantity', 'quantity_required');
  }
  if (rules.method === 'periodic' && (rules.frequency === null || !ACCRUAL_FREQUENCIES.includes(rules.frequency))) add('frequency', 'frequency_required');
  if (rules.method === 'per_hours_worked') {
    if (rules.ratePerHour === null || !Quantity.is(rules.ratePerHour) || !Quantity.isPositive(rules.ratePerHour as Quantity)) add('ratePerHour', 'rate_required');
  }
  if (!Quantity.isPositive(rules.rounding.step)) add('rounding.step', 'rounding_step');
  if (!ROUNDINGS.includes(rules.rounding.mode)) add('rounding.mode', 'rounding_mode');
  if (!CYCLE_ANCHORS.includes(rules.cycle.anchor)) add('cycle.anchor', 'cycle_anchor');
  if (rules.cycle.anchor === 'calendar_date') {
    const valid = Number.isInteger(rules.cycle.month) && Number.isInteger(rules.cycle.day) && rules.cycle.month >= 1 && rules.cycle.month <= 12
      && rules.cycle.day >= 1 && rules.cycle.day <= 28;
    if (!valid) add('cycle', 'cycle_date');
  }
  if (Quantity.isNegative(rules.negativeLimit)) add('negativeLimit', 'negative_limit');
  if (!Number.isInteger(rules.waitingDays) || rules.waitingDays < 0 || rules.waitingDays > 730) add('waitingDays', 'waiting_days');
  const years = rules.seniorityTiers.map(tier => tier.afterYears);
  if (years.some(value => !Number.isInteger(value) || value < 1) || new Set(years).size !== years.length) add('seniorityTiers', 'seniority_tiers');
  if (rules.seniorityTiers.some(tier => !Quantity.isPositive(tier.extra))) add('seniorityTiers', 'seniority_extra');
  if (rules.carryOver) {
    if (rules.carryOver.cap !== null && Quantity.isNegative(rules.carryOver.cap)) add('carryOver.cap', 'carry_over_cap');
    const months = rules.carryOver.expiresAfterMonths;
    if (months !== null && (!Number.isInteger(months) || months < 1 || months > 60)) add('carryOver.expiresAfterMonths', 'carry_over_expiry');
  }
  return problems;
}

/** One cycle: first and last day (inclusive). */
export interface Cycle {
  readonly from: LocalDate;
  readonly to: LocalDate;
}

/** The cycle that contains a date, for a relationship that started on `start`. */
export function cycleContaining(rules: Pick<PolicyRules, 'cycle'>, start: LocalDate, date: LocalDate): Cycle {
  const { year } = LocalDate.parts(date);
  let from: LocalDate;
  if (rules.cycle.anchor === 'calendar_date') {
    from = LocalDate.of(year, rules.cycle.month, rules.cycle.day);
  }
  else {
    const years = Math.max(0, year - LocalDate.parts(start).year);
    from = LocalDate.addYears(start, years);
  }
  if (LocalDate.compare(from, date) > 0) from = LocalDate.addYears(from, -1);
  if (rules.cycle.anchor === 'hire_anniversary' && LocalDate.compare(from, start) < 0) from = start;
  return { from, to: LocalDate.addDays(LocalDate.addYears(from, 1), -1) };
}

/** The cycles from the one containing `from` to the one containing `to`, in order. */
export function cyclesBetween(rules: Pick<PolicyRules, 'cycle'>, start: LocalDate, from: LocalDate, to: LocalDate): Cycle[] {
  const cycles: Cycle[] = [];
  let cycle = cycleContaining(rules, start, from);
  while (LocalDate.compare(cycle.from, to) <= 0 && cycles.length < 50) {
    cycles.push(cycle);
    const next = LocalDate.addDays(cycle.to, 1);
    cycle = { from: next, to: LocalDate.addDays(LocalDate.addYears(next, 1), -1) };
  }
  return cycles;
}

/** The entries a cycle should hold, before the ledger is compared with them. */
export interface PlannedEntry {
  /** Stable within the cycle: `grant`, `accrual:2026-01-31`. With the relationship, policy and cycle it is the idempotency key. */
  readonly step: string;
  readonly kind: 'grant' | 'accrual';
  readonly quantity: Quantity;
  readonly effectiveOn: LocalDate;
}

/** What a cycle's lot looks like for a relationship. */
export interface PlannedCycle {
  readonly cycle: Cycle;
  readonly earnFrom: LocalDate;
  readonly earnTo: LocalDate;
  readonly availableFrom: LocalDate;
  readonly useBy: LocalDate;
  readonly entries: readonly PlannedEntry[];
  /** Months of `per_hours_worked` whose hours are unknown: nothing was posted for them. */
  readonly unknownHours: readonly LocalDate[];
}

export interface CycleFacts {
  readonly start: LocalDate;
  readonly end: LocalDate | null;
  /** Posting happens only for steps due on or before this date. */
  readonly asOf: LocalDate;
  /** Days of a range paused by a pausing category. */
  pausedDays(from: LocalDate, to: LocalDate): number;
  /** Hours worked in a range, or `null` when unknown. */
  hoursWorked(from: LocalDate, to: LocalDate): Quantity | null;
}

const inclusiveDays = (from: LocalDate, to: LocalDate) => LocalDate.daysBetween(from, to) + 1;

function employedDays(range: Cycle, facts: CycleFacts): { from: LocalDate; to: LocalDate; days: number } | null {
  const from = LocalDate.max(range.from, facts.start);
  const to = facts.end ? LocalDate.min(range.to, facts.end) : range.to;
  if (LocalDate.compare(from, to) > 0) return null;
  return { from, to, days: inclusiveDays(from, to) };
}

/** The cycle's quantity with the seniority tier that applies at its start. */
export function cycleQuantity(rules: PolicyRules, cycle: Cycle, start: LocalDate): Quantity {
  const base = rules.quantity ?? Quantity.zero;
  const service = serviceYears(start, cycle.from);
  const tier = [...rules.seniorityTiers].sort((a, b) => b.afterYears - a.afterYears).find(item => service >= item.afterYears);
  return tier ? Quantity.plus(base, tier.extra) : base;
}

/** Whole years from `start` to `on`. */
export function serviceYears(start: LocalDate, on: LocalDate): number {
  let years = Math.max(0, LocalDate.parts(on).year - LocalDate.parts(start).year);
  while (years > 0 && LocalDate.compare(LocalDate.addYears(start, years), on) > 0) years -= 1;
  return years;
}

function periodsOf(cycle: Cycle, frequency: AccrualFrequency): Cycle[] {
  const months = frequency === 'monthly' ? 1 : 3;
  const periods: Cycle[] = [];
  for (let from = cycle.from; LocalDate.compare(from, cycle.to) <= 0;) {
    const next = LocalDate.addMonths(from, months);
    const to = LocalDate.min(LocalDate.addDays(next, -1), cycle.to);
    periods.push({ from, to });
    from = next;
  }
  return periods;
}

/**
 * What one cycle generates for a relationship, as of a date. Steps due after `asOf` are left out;
 * a cycle with no employed day generates nothing.
 */
export function planCycle(rules: PolicyRules, cycle: Cycle, facts: CycleFacts): PlannedCycle | null {
  const employed = employedDays(cycle, facts);
  if (!employed) return null;
  const availableFrom = LocalDate.max(employed.from, LocalDate.addDays(facts.start, rules.waitingDays));
  const base: Omit<PlannedCycle, 'entries' | 'unknownHours'> = {
    cycle, earnFrom: employed.from, earnTo: employed.to, availableFrom, useBy: cycle.to,
  };
  const step = rules.rounding.step;
  const mode = rules.rounding.mode;
  const total = cycleQuantity(rules, cycle, facts.start);
  const cycleDays = inclusiveDays(cycle.from, cycle.to);

  if (rules.method === 'manual') return { ...base, entries: [], unknownHours: [] };

  if (rules.method === 'front_loaded') {
    if (LocalDate.compare(employed.from, facts.asOf) > 0) return { ...base, entries: [], unknownHours: [] };
    const quantity = rules.prorate ? Quantity.scale(total, employed.days, cycleDays, step, mode) : total;
    return { ...base, entries: Quantity.isPositive(quantity) ? [{ step: 'grant', kind: 'grant', quantity, effectiveOn: employed.from }] : [], unknownHours: [] };
  }

  const frequency = rules.method === 'periodic' ? rules.frequency ?? 'monthly' : 'monthly';
  const periods = periodsOf(cycle, frequency);
  const entries: PlannedEntry[] = [];
  const unknownHours: LocalDate[] = [];
  for (const period of periods) {
    if (LocalDate.compare(period.to, facts.asOf) > 0) break;
    const inPeriod = employedDays(period, facts);
    if (!inPeriod) continue;
    let quantity: Quantity;
    if (rules.method === 'periodic') {
      const share = Quantity.scale(total, 1, periods.length, '0.0001' as Quantity, 'nearest');
      const counted = Math.max(0, inPeriod.days - facts.pausedDays(inPeriod.from, inPeriod.to));
      const periodDays = inclusiveDays(period.from, period.to);
      quantity = rules.prorate || counted < periodDays ? Quantity.scale(share, counted, periodDays, step, mode) : Quantity.round(share, step, mode);
    }
    else {
      const hours = facts.hoursWorked(inPeriod.from, inPeriod.to);
      if (hours === null) {
        unknownHours.push(period.from);
        continue;
      }
      quantity = Quantity.times(hours, rules.ratePerHour ?? '0', step, mode);
    }
    if (Quantity.isPositive(quantity)) entries.push({ step: `accrual:${period.to}`, kind: 'accrual', quantity, effectiveOn: period.to });
  }
  return { ...base, entries, unknownHours };
}

/** What happens to a cycle's remaining quantity when it closes: carried (with its expiry) and expired. */
export function closeCycle(rules: Pick<PolicyRules, 'carryOver'>, cycle: Cycle, remaining: Quantity): { carry: Quantity; carryExpiresOn: LocalDate | null; expire: Quantity } {
  if (!Quantity.isPositive(remaining)) return { carry: Quantity.zero, carryExpiresOn: null, expire: Quantity.zero };
  const carryOver = rules.carryOver;
  if (!carryOver) return { carry: Quantity.zero, carryExpiresOn: null, expire: remaining };
  const carry = carryOver.cap === null ? remaining : Quantity.min(remaining, carryOver.cap);
  const months = carryOver.expiresAfterMonths;
  return {
    carry,
    carryExpiresOn: months === null ? null : LocalDate.addMonths(LocalDate.addDays(cycle.to, 1), months),
    expire: Quantity.minus(remaining, carry),
  };
}
