/**
 * Ports declared by operation group `base` of the `pay` area. Re-exported by the area's `ports.ts`,
 * the file Country Packs import.
 *
 * - `pay.statutory`, a statutory port: the Pay Units a pack allows, the schedule frequencies and
 *   the default schedule of a Legal Entity, and the floor comparison across units and contracted
 *   hours. The `generic` pack implements no statutory port, so a country without a pack allows
 *   every unit and frequency and compares no floor ("records only"). The schemas of Tax Profile,
 *   Pay Declaration, Employer Pay Settings, Tax Allocation and payment schemes, the named statutory
 *   money parameters and the set-off cap are in the `tax` group's ports.
 * - The Rule Parameter `pay.salary_floor`: the lowest base pay the law, a
 *   Collective Agreement or a Company Policy allows, per month of full-time work, qualified by the
 *   relationship's Job, its function and its weekly-hours band. A floor is a check on base pay,
 *   never a pay value. Packs implement it (`implementRuleParameter`) in their `pay/` sub-folder;
 *   the `pay` composition registers the implementations.
 */
import { definePort } from '../../../kernel/country';
import type { Money } from '../../../kernel/quantities';
import type { LocalDate } from '../../../kernel/time';
import { defineRuleParameter } from '../../../kernel/rules';
import { HOURS_BANDS, type FloorStatus } from './domain/floor';
import type { PayUnit, PaymentRule, ScheduleFrequency } from './domain/base-pay';

export { FULL_TIME_WEEKLY_HOURS, HOURS_BANDS, compareAcrossUnits, hoursOfBand } from './domain/floor';
export type { FloorReference, FloorStatus, HoursBand, UnitFactors } from './domain/floor';

/** The schedule a Legal Entity gets when a relationship's base pay names none. */
export interface DefaultSchedule {
  readonly frequency: ScheduleFrequency;
  readonly paymentRule: PaymentRule;
  readonly paymentOffset: number;
  readonly cutOffDays: number;
}

/** What the floor comparison is given: the amount and how it is expressed, the contracted hours and the floor that resolved. */
export interface FloorComparison {
  readonly amount: string;
  readonly currency: string;
  readonly payUnit: PayUnit;
  /** The contracted weekly hours, or `null` when none is recorded. */
  readonly weeklyHours: number | null;
  /** The resolved floor: per month of `weeklyHours` hours, with where it came from. */
  readonly floor: { readonly amount: string; readonly currency: string; readonly weeklyHours: number; readonly source: string };
  readonly date: LocalDate;
}

export type TransportShare = { amount: string; verdict: 'actual_cost' | 'salary_cap' } | { verdict: 'needs_review' };

export interface PayStatutoryPort {
  transportShare?(monthlyBase: Money, cost: Money): TransportShare;
  /** The Pay Units a relationship of the pack's countries may be paid in on a date. */
  allowedUnits(date: LocalDate): readonly PayUnit[];
  /** The schedule frequencies the pack allows (Brazil: monthly). */
  readonly scheduleFrequencies: readonly ScheduleFrequency[];
  readonly defaultSchedule: DefaultSchedule;
  /**
   * Compares an amount with the floor resolved for the relationship (`pay.salary_floor`), across
   * units and contracted hours: `at_or_above`, `below` or `not_checked` (the amount's unit has no
   * monthly meaning in the country). Pure.
   */
  compareToFloor(input: FloorComparison): FloorStatus;
}

export const payStatutoryPort = definePort<PayStatutoryPort>({
  name: 'pay.statutory',
  statutory: true,
  labelKey: 'huvela.pay.base.ports.statutory',
});

/**
 * The salary floor: money per month of full-time work. A row (of a Collective Agreement clause or a
 * Company Policy) names the Job, the function and the hours band it is for; one that names none is
 * for everyone. A row that names an hours band states the monthly floor of that band.
 */
export const salaryFloor = defineRuleParameter({
  key: 'pay.salary_floor',
  type: 'money',
  unit: 'per_month',
  labelKey: 'huvela.pay.base.parameters.salary_floor',
  qualifiers: {
    job: { kind: 'id' },
    function: { kind: 'id' },
    hours_band: { kind: 'code', values: HOURS_BANDS.map(band => band.code) },
  },
});
