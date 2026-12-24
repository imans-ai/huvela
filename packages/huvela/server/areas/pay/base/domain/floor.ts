/**
 * The floor comparison as pure rules. The floor is the Rule Parameter `pay.salary_floor` (a
 * qualified money parameter, per Job or function and weekly hours band); the pack compares an
 * amount with it across Pay Units and contracted hours (`pay.statutory.compareToFloor`), using the
 * conversions below with the factors its country sets. No I/O.
 *
 * A floor is stated per month for full-time work, unless the row that supplied it names an hours
 * band: then it is the monthly floor of that band. An amount is first expressed as a month of the
 * floor's hours: an hourly amount is multiplied by the hours of the month (weekly hours times the
 * pack's weeks-to-month factor), the other units by their own factor, and a monthly, daily, weekly
 * or fortnightly amount of a part-time contract is scaled up to the floor's hours first, so that
 * half time at half the floor is not below it.
 */
import type { PayUnit } from './base-pay';

/** What a floor check says about one amount on one date. */
export type FloorStatus
  = | { readonly state: 'not_checked'; readonly reason: 'floor_values_unavailable' | 'no_amount' | 'unsupported' | 'no_floor' | 'not_in_force' }
    | { readonly state: 'at_or_above'; readonly floor: FloorReference }
    | { readonly state: 'below'; readonly floor: FloorReference; readonly exception: boolean }
    | { readonly state: 'needs_review'; readonly reason: 'needs_review' | 'conflict' | 'uncertain_applicability' | 'stale_dataset' };

/** The floor a comparison used, for the explanation shown beside it. */
export interface FloorReference {
  /** The floor, per month of `weeklyHours`. */
  readonly amount: string;
  readonly currency: string;
  /** The weekly hours the floor is stated for (44 for the national minimum wage). */
  readonly weeklyHours: number;
  /** The amount compared, as a month of the floor's hours. */
  readonly comparedAmount: string;
  /** Where the value came from (a dataset, a clause version, a Company Policy). */
  readonly source: string;
}

/** Whether a status stops a Movement from being recorded (below a resolved floor without an exception). */
export function floorBlocks(status: FloorStatus): boolean {
  return status.state === 'below' && !status.exception;
}

/** Whether a status asks for an acknowledgement and a finding on every run until it resolves. */
export function floorWarns(status: FloorStatus): boolean {
  return status.state === 'needs_review';
}

/** The status of an amount that cannot be compared: `no_amount` for `variable_only`, otherwise the given reason. */
export function uncheckedFloor(amount: string | null, reason: 'floor_values_unavailable' | 'unsupported' | 'no_floor' | 'not_in_force' = 'floor_values_unavailable'): FloorStatus {
  return { state: 'not_checked', reason: amount === null ? 'no_amount' : reason };
}

/** How many months of the floor's hours an amount in each unit is worth, as a country sets them. */
export interface UnitFactors {
  /** Weeks to a month for an hourly amount: weekly hours times this (Brazil: 5, the divisor 220 of a 44-hour week). */
  readonly hourlyWeeksPerMonth: number;
  readonly dailyPerMonth: number;
  readonly weeklyPerMonth: number;
  readonly fortnightlyPerMonth: number;
}

/** What `compareAcrossUnits` is given. */
export interface Comparison {
  /** The amount with the contracted hours it is paid for; `weeklyHours` `null` when none is recorded. */
  readonly amount: string;
  readonly payUnit: PayUnit;
  readonly weeklyHours: number | null;
  /** The floor, per month of `floorHours`. */
  readonly floor: string;
  readonly floorHours: number;
  readonly factors: UnitFactors;
}

/** Scales are decimal strings with two to four digits; compare in hundred-thousandths to stay exact. */
const SCALE = 100_000n;

function units(text: string): bigint {
  const [whole = '0', fraction = ''] = text.split('.');
  return BigInt(whole) * SCALE + BigInt((fraction + '00000').slice(0, 5));
}

function text(value: bigint): string {
  const whole = value / SCALE;
  const rest = (value % SCALE).toString().padStart(5, '0').slice(0, 4);
  return `${whole}.${rest}`;
}

/** An amount of a factor given with up to three decimals (`30/7` is passed as `4.2857`). */
function times(value: bigint, factor: number): bigint {
  return (value * BigInt(Math.round(factor * 10_000))) / 10_000n;
}

/**
 * The amount as a month of the floor's hours, or `null` when its unit has no monthly meaning
 * (`per_unit`, `variable_only`, `annual`).
 */
export function monthlyEquivalent(input: Pick<Comparison, 'amount' | 'payUnit' | 'weeklyHours' | 'floorHours' | 'factors'>): string | null {
  const amount = units(input.amount);
  const { factors } = input;
  let month: bigint;
  switch (input.payUnit) {
    case 'hourly':
      return text(times(amount, input.floorHours * factors.hourlyWeeksPerMonth));
    case 'daily':
      month = times(amount, factors.dailyPerMonth);
      break;
    case 'weekly':
      month = times(amount, factors.weeklyPerMonth);
      break;
    case 'fortnightly':
      month = times(amount, factors.fortnightlyPerMonth);
      break;
    case 'monthly':
      month = amount;
      break;
    default:
      return null;
  }
  const hours = input.weeklyHours;
  if (hours !== null && hours > 0 && hours < input.floorHours) month = (month * BigInt(Math.round(input.floorHours * 100))) / BigInt(Math.round(hours * 100));
  return text(month);
}

/** Whether the amount reaches the floor: `null` when the amount's unit cannot be compared. */
export function compareAcrossUnits(input: Comparison): { readonly reaches: boolean; readonly compared: string } | null {
  const compared = monthlyEquivalent(input);
  if (compared === null) return null;
  return { reaches: units(compared) >= units(input.floor), compared };
}

/** The weekly hours of the full-time week the national minimum wage is stated for. */
export const FULL_TIME_WEEKLY_HOURS = 44;

/** The weekly-hours bands a floor row may name, with their hours: the band of a contract is the smallest one that holds its hours. */
export const HOURS_BANDS = [
  { code: 'h20', hours: 20 },
  { code: 'h25', hours: 25 },
  { code: 'h30', hours: 30 },
  { code: 'h36', hours: 36 },
  { code: 'h40', hours: 40 },
  { code: 'h44', hours: 44 },
] as const;

export type HoursBand = (typeof HOURS_BANDS)[number]['code'];

/** The band that holds a contract's weekly hours (`null` when none is recorded or it exceeds the last band). */
export function hoursBandOf(weeklyHours: number | null): HoursBand | null {
  if (weeklyHours === null || !(weeklyHours > 0)) return null;
  return HOURS_BANDS.find(band => weeklyHours <= band.hours)?.code ?? null;
}

/** The weekly hours a band stands for. */
export function hoursOfBand(code: string): number | null {
  return HOURS_BANDS.find(band => band.code === code)?.hours ?? null;
}
