/**
 * Budget arithmetic of a Compensation Review. Pure, on decimal strings.
 *
 * - A Budget Pool is funded once at launch: a percent of the eligible pay of its rows, annualised,
 *   or an amount. Money is per currency; nothing is ever converted.
 * - A recurring proposal consumes the annualised difference between the new and the current pay,
 *   without employer charges. Annualisation is twelve monthly payments, one annual payment or
 *   2,080 hours (40 a week) until the pack's `compensation.payBasis` declares more; a pool funded
 *   from eligible pay uses the same factor, so its percent is unaffected.
 * - Amounts are tracked as proposed (every current proposal), reserved (approved, not landed) and
 *   committed (landed); an excluded row consumes nothing.
 * - Over budget: `warn`, `require_exception_stage` (the package exports `budget_exceeded`, which
 *   adds the budget authority to the route) or `block` (a package cannot be submitted).
 * - The roll-up adds each unit's pools to every unit above it, per currency.
 */
import type { Id } from '../../../../kernel/ids';
import { ZERO, compare, divide, format, minus, parse, plus, times } from '../../structures/domain/decimal';

export const FUNDING_METHODS = ['percent_of_eligible_pay', 'amount', 'sum_of_guideline_targets'] as const;
export type FundingMethod = (typeof FUNDING_METHODS)[number];

export const OVER_BUDGET_MODES = ['warn', 'require_exception_stage', 'block'] as const;
export type OverBudgetMode = (typeof OVER_BUDGET_MODES)[number];

/** Where a row's consumption stands. */
export type BudgetStage = 'proposed' | 'reserved' | 'committed' | 'excluded';

const ANNUAL_FACTORS: Readonly<Record<string, string>> = { monthly: '12', annual: '1', hourly: '2080' };

/** The factor that annualises an amount of a Pay Unit, or `null` for a unit without one. */
export const annualFactor = (payUnit: string): string | null => ANNUAL_FACTORS[payUnit] ?? null;

/** An amount annualised, two places; `null` for a unit without a factor. */
export function annualise(amount: string, payUnit: string): string | null {
  const factor = annualFactor(payUnit);
  return factor === null ? null : format(times(parse(amount), parse(factor)), 2);
}

/** What a recurring proposal consumes: (new − current) annualised, two places; `null` without a factor. */
export function consumption(current: string, proposed: string, payUnit: string): string | null {
  const factor = annualFactor(payUnit);
  if (factor === null) return null;
  return format(times(minus(parse(proposed), parse(current)), parse(factor)), 2);
}

/** The sum of amounts, two places. */
export const sumAmounts = (values: readonly string[]): string => format(values.reduce((sum, value) => plus(sum, parse(value)), ZERO), 2);

/** The authorised amount of a pool at launch. */
export function fundPool(input: { readonly method: FundingMethod; readonly percent: string | null; readonly amount: string | null; readonly eligibleAnnualPay: readonly string[]; readonly guidelineTargets?: readonly string[] }): string {
  if (input.method === 'amount') return format(parse(input.amount ?? '0'), 2);
  if (input.method === 'sum_of_guideline_targets') return sumAmounts(input.guidelineTargets ?? []);
  const base = input.eligibleAnnualPay.reduce((sum, value) => plus(sum, parse(value)), ZERO);
  return format(times(base, parse(input.percent ?? '0')) / 100n, 2);
}

/** Annualised target contribution, rounded once per participant. A target cannot fund a negative budget. */
export function targetContribution(annualPay: string, target: string, proration: string): string {
  return compare(parse(target), ZERO) <= 0 ? '0.00' : format(times(times(parse(annualPay), parse(target)), parse(proration)) / 100n, 2);
}

export interface BudgetItem {
  readonly consumption: string;
  readonly stage: BudgetStage;
}

export interface Meter {
  readonly authorised: string;
  readonly proposed: string;
  readonly reserved: string;
  readonly committed: string;
  /** authorised − proposed; negative when over. */
  readonly remaining: string;
  /** proposed ÷ authorised, four places; `null` for a pool of zero. */
  readonly ratio: string | null;
  readonly over: boolean;
}

/** The budget meter of one pool. */
export function meterOf(authorised: string, items: readonly BudgetItem[]): Meter {
  let proposed = ZERO;
  let reserved = ZERO;
  let committed = ZERO;
  for (const item of items) {
    if (item.stage === 'excluded') continue;
    const value = parse(item.consumption);
    proposed = plus(proposed, value);
    if (item.stage === 'reserved') reserved = plus(reserved, value);
    if (item.stage === 'committed') committed = plus(committed, value);
  }
  const limit = parse(authorised);
  const ratio = divide(proposed, limit);
  return {
    authorised: format(limit, 2),
    proposed: format(proposed, 2),
    reserved: format(reserved, 2),
    committed: format(committed, 2),
    remaining: format(minus(limit, proposed), 2),
    ratio: ratio === null ? null : format(ratio, 4),
    over: compare(proposed, limit) > 0,
  };
}

/** Adds meters of one currency. */
export function addMeters(meters: readonly Meter[]): Meter {
  const sum = (key: 'authorised' | 'proposed' | 'reserved' | 'committed') => meters.reduce((total, meter) => plus(total, parse(meter[key])), ZERO);
  const authorised = sum('authorised');
  const proposed = sum('proposed');
  const ratio = divide(proposed, authorised);
  return {
    authorised: format(authorised, 2),
    proposed: format(proposed, 2),
    reserved: format(sum('reserved'), 2),
    committed: format(sum('committed'), 2),
    remaining: format(minus(authorised, proposed), 2),
    ratio: ratio === null ? null : format(ratio, 4),
    over: compare(proposed, authorised) > 0,
  };
}

/** What the over-budget mode makes of a meter: nothing, a warning, the exception stage, or a block. */
export function overBudgetOutcome(mode: OverBudgetMode, meter: Pick<Meter, 'over'>): 'within' | 'warn' | 'exception' | 'block' {
  if (!meter.over) return 'within';
  return mode === 'warn' ? 'warn' : mode === 'block' ? 'block' : 'exception';
}

export interface UnitNode {
  readonly id: Id;
  readonly parentId: Id | null;
}

export interface PoolMeter {
  readonly budgetUnitId: Id;
  readonly currency: string;
  readonly meter: Meter;
}

/**
 * The roll-up across the budget-unit tree: for every unit, per currency, its own pools plus every
 * pool of the units below it. A unit whose parent is not in the list is a root.
 */
export function rollUp(units: readonly UnitNode[], pools: readonly PoolMeter[]): ReadonlyMap<Id, ReadonlyMap<string, Meter>> {
  const parentOf = new Map(units.map(unit => [unit.id, unit.parentId]));
  const collected = new Map<Id, Map<string, Meter[]>>();
  for (const pool of pools) {
    const seen = new Set<Id>();
    let current: Id | null = pool.budgetUnitId;
    while (current !== null && !seen.has(current) && parentOf.has(current)) {
      seen.add(current);
      const byCurrency = collected.get(current) ?? new Map<string, Meter[]>();
      byCurrency.set(pool.currency, [...(byCurrency.get(pool.currency) ?? []), pool.meter]);
      collected.set(current, byCurrency);
      current = parentOf.get(current) ?? null;
    }
  }
  return new Map([...collected].map(([id, byCurrency]) => [id, new Map([...byCurrency].map(([currency, meters]) => [currency, addMeters(meters)]))]));
}
