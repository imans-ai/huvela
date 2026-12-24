/**
 * The review of a pay proposal against the range that applies: where the proposed Reference Pay
 * sits, the warnings the range and the policy parameters raise, and the facts exported for Approval
 * Route conditions. It warns and never blocks: below the legal floor is the base pay owner's error,
 * below the range minimum only a warning here. Pure; every amount is already in the range's
 * currency and basis at full-time equivalent.
 *
 * Warnings:
 * - `below_minimum`, `above_maximum`: the proposed Reference Pay against the range.
 * - `step_not_in_range`: the placement names a Step the range does not have (the Job changed).
 * - `step_value_mismatch`: under Step enforcement `exact`, the pay differs from the Step's value.
 * - `pay_not_on_step`: under `exact`, no Step is named and the pay equals none.
 * - `hire_above_policy`: a hire lands above `compensation.hire_max_range_position`.
 * - `promotion_increase_below_policy`, `promotion_increase_above_policy`: a promotion's increase
 *   outside `compensation.promotion_min_increase` and `compensation.promotion_max_increase`.
 * - `promotion_below_new_minimum`: a promotion lands below the new range's minimum while
 *   `compensation.promotion_lands_at_range_minimum` holds.
 * - `increase_above_threshold`: an off-cycle increase above `compensation.exception_increase_threshold`.
 *
 * Exported facts: `increase_percent`, `new_range_position`, `above_max`, `below_min`, `off_cycle`,
 * `budget_exceeded`, `in_open_review`, `promotion`, and `exception` (any of the conditions the log
 * sends to the budget authority). There are no Budget Pools or open reviews yet, so
 * `budget_exceeded` and `in_open_review` are always false.
 */
import type { StepContent, StepEnforcement } from '../schema';
import { compare, divide, format, minus, parse } from './decimal';
import { type Position, positionOf } from './measure';

export interface ReviewRange {
  readonly min: string;
  readonly midpoint: string;
  readonly max: string;
  readonly steps: readonly StepContent[];
  readonly stepEnforcement: StepEnforcement;
}

/** The policy parameters in force for the relationship, each `null` when not set (the policy is not applied). */
export interface ReviewPolicies {
  readonly hireMaxRangePosition: string | null;
  readonly promotionMinIncrease: string | null;
  readonly promotionMaxIncrease: string | null;
  readonly promotionLandsAtRangeMinimum: boolean | null;
  readonly exceptionIncreaseThreshold: string | null;
}

export const NO_POLICIES: ReviewPolicies = {
  hireMaxRangePosition: null,
  promotionMinIncrease: null,
  promotionMaxIncrease: null,
  promotionLandsAtRangeMinimum: null,
  exceptionIncreaseThreshold: null,
};

export interface ReviewFiguresInput {
  readonly hire: boolean;
  /** The Movement's reason class is `promotion`. */
  readonly promotion: boolean;
  /** Proposed outside a Compensation Review. */
  readonly offCycle: boolean;
  /** The range that applies after the proposal, or `null` when none does. */
  readonly range: ReviewRange | null;
  /** Reference Pay before and after, normalised; `null` when there is none or it cannot be compared. */
  readonly before: string | null;
  readonly after: string | null;
  /** The Step the proposal places the person on. */
  readonly stepCode: string | null;
  readonly policies: ReviewPolicies;
}

export const REVIEW_WARNINGS = [
  'below_minimum',
  'above_maximum',
  'step_not_in_range',
  'step_value_mismatch',
  'pay_not_on_step',
  'hire_above_policy',
  'promotion_increase_below_policy',
  'promotion_increase_above_policy',
  'promotion_below_new_minimum',
  'increase_above_threshold',
] as const;
export type ReviewWarningCode = (typeof REVIEW_WARNINGS)[number];

export interface ReviewWarning {
  readonly code: ReviewWarningCode;
  /** Amounts as decimals in the range's currency; percentages with one place. */
  readonly params: Readonly<Record<string, string>>;
}

/** The facts an Approval Route condition may use (`code`-free: numbers and booleans). */
export interface ReviewFacts {
  readonly increase_percent: number | null;
  readonly new_range_position: number | null;
  readonly above_max: boolean;
  readonly below_min: boolean;
  readonly off_cycle: boolean;
  readonly budget_exceeded: boolean;
  readonly in_open_review: boolean;
  readonly promotion: boolean;
  readonly exception: boolean;
}

export interface ReviewOutcome {
  readonly before: Position | null;
  readonly after: Position | null;
  /** (after − before) ÷ before, four places; `null` without both or with nothing before. */
  readonly increase: string | null;
  readonly warnings: readonly ReviewWarning[];
  readonly facts: ReviewFacts;
}

/** A fraction as a percentage with one place: `0.125` → `12.5`. */
export const percent = (fraction: string): string => format(parse(fraction) * 100n, 1);

function increaseOf(before: string | null, after: string | null): string | null {
  if (before === null || after === null) return null;
  const base = parse(before);
  if (base <= 0n) return null;
  const ratio = divide(minus(parse(after), base), base);
  return ratio === null ? null : format(ratio, 4);
}

const above = (value: string, limit: string): boolean => compare(parse(value), parse(limit)) > 0;
const belowLimit = (value: string, limit: string): boolean => compare(parse(value), parse(limit)) < 0;

/** Reviews a proposal's figures; see the file's head. */
export function reviewFigures(input: ReviewFiguresInput): ReviewOutcome {
  const { range, policies } = input;
  const content = range ? { gradeId: '', min: range.min, midpoint: range.midpoint, max: range.max, steps: range.steps } : null;
  const before = content && input.before !== null ? positionOf(input.before, content) : null;
  const after = content && input.after !== null ? positionOf(input.after, content) : null;
  const increase = increaseOf(input.before, input.after);
  const warnings: ReviewWarning[] = [];
  const pay = input.after;

  if (range && pay !== null && after) {
    if (after.belowMinimum) warnings.push({ code: 'below_minimum', params: { pay, min: range.min } });
    if (after.aboveMaximum) warnings.push({ code: 'above_maximum', params: { pay, max: range.max } });
  }
  if (range && input.stepCode !== null) {
    const step = range.steps.find(item => item.code === input.stepCode);
    if (!step) warnings.push({ code: 'step_not_in_range', params: { step: input.stepCode } });
    else if (range.stepEnforcement === 'exact' && pay !== null && compare(parse(pay), parse(step.value)) !== 0) {
      warnings.push({ code: 'step_value_mismatch', params: { step: step.code, value: step.value, pay } });
    }
  }
  else if (range && range.stepEnforcement === 'exact' && range.steps.length > 0 && pay !== null && after?.stepCode === null) {
    warnings.push({ code: 'pay_not_on_step', params: { pay } });
  }
  if (input.hire && policies.hireMaxRangePosition !== null && after?.rangePosition && above(after.rangePosition, policies.hireMaxRangePosition)) {
    warnings.push({ code: 'hire_above_policy', params: { position: percent(after.rangePosition), limit: percent(policies.hireMaxRangePosition) } });
  }
  if (input.promotion && increase !== null) {
    if (policies.promotionMinIncrease !== null && belowLimit(increase, policies.promotionMinIncrease)) {
      warnings.push({ code: 'promotion_increase_below_policy', params: { increase: percent(increase), limit: percent(policies.promotionMinIncrease) } });
    }
    if (policies.promotionMaxIncrease !== null && above(increase, policies.promotionMaxIncrease)) {
      warnings.push({ code: 'promotion_increase_above_policy', params: { increase: percent(increase), limit: percent(policies.promotionMaxIncrease) } });
    }
  }
  if (input.promotion && policies.promotionLandsAtRangeMinimum === true && range && pay !== null && after?.belowMinimum) {
    warnings.push({ code: 'promotion_below_new_minimum', params: { pay, min: range.min } });
  }
  const overThreshold = input.offCycle && increase !== null && policies.exceptionIncreaseThreshold !== null && above(increase, policies.exceptionIncreaseThreshold);
  if (overThreshold) {
    warnings.push({ code: 'increase_above_threshold', params: { increase: percent(increase!), limit: percent(policies.exceptionIncreaseThreshold!) } });
  }

  const aboveMax = after?.aboveMaximum ?? false;
  const belowMin = after?.belowMinimum ?? false;
  return {
    before,
    after,
    increase,
    warnings,
    facts: {
      increase_percent: increase === null ? null : Number(format(parse(increase) * 100n, 2)),
      new_range_position: after?.rangePosition ? Number(after.rangePosition) : null,
      above_max: aboveMax,
      below_min: belowMin,
      off_cycle: input.offCycle,
      budget_exceeded: false,
      in_open_review: false,
      promotion: input.promotion,
      exception: aboveMax || belowMin || overThreshold,
    },
  };
}
