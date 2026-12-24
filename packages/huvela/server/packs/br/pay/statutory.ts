/**
 * The Brazil pack's implementation of the `pay.statutory` port
 * (not legal advice).
 *
 * - Pay Units: those eSocial knows for the contractual salary (per hour, day, week, fortnight,
 *   month, per task, and "not applicable" for pay that is only variable); an annual salary is not
 *   one of them.
 * - Schedules are monthly (the "competência"); the default one is paid by the fifth day of the next
 *   month with inputs closing five days before the month ends. The legal deadline is the fifth
 *   business day counting Saturdays: that is the `payroll.calendar` port's deadline, not this
 *   schedule's rule, which only names the payment date the employer plans.
 * - The floor comparison expresses the amount as a month of the floor's hours: an hourly amount
 *   times the hours of the month (the weekly hours times five: 220 hours for the 44-hour week),
 *   a daily amount times 30, a weekly one times 30/7 and a fortnightly one times two, scaling a
 *   part-time contract to the floor's hours first. The factors are the working reading of CLT
 *   art. 64 and the minimum wage's own hourly and daily values (Decreto 12.797/2025 states R$ 54,04
 *   a day and R$ 7,37 an hour for R$ 1.621,00 a month); they await validation
 *   (needs-validation: br.pay.floor-conversion).
 */
import { type PayStatutoryPort, type TransportShare, type UnitFactors, compareAcrossUnits, payStatutoryPort } from '../../../areas/pay/ports';
import { implementPort } from '../../../kernel/country/ports';
import { type Money, Rate } from '../../../kernel/quantities';
import { br } from '../pack';

const UNITS = ['hourly', 'daily', 'weekly', 'fortnightly', 'monthly', 'per_unit', 'variable_only'] as const;

/** The conversions of the Brazilian floor check. */
const FACTORS: UnitFactors = { hourlyWeeksPerMonth: 5, dailyPerMonth: 30, weeklyPerMonth: 4.2857, fortnightlyPerMonth: 2 };

/** Lei 7.418 (transport voucher). */
export function brTransportShare(monthlyBase: Money, cost: Money): TransportShare {
  if (monthlyBase.isNegative() || cost.isNegative() || monthlyBase.currency.code !== cost.currency.code) return { verdict: 'needs_review' };
  const cap = monthlyBase.times(Rate.parse('0.06')).round({ scale: cost.currency.exponent, mode: 'floor', point: 'transport_cap' });
  const lesser = cost.compare(cap) <= 0;
  return { amount: (lesser ? cost : cap).toDecimalString(cost.currency.exponent), verdict: lesser ? 'actual_cost' : 'salary_cap' };
}

const statutory: PayStatutoryPort = {
  transportShare: brTransportShare,
  allowedUnits: () => UNITS,
  scheduleFrequencies: ['monthly'],
  defaultSchedule: { frequency: 'monthly', paymentRule: 'day_of_next_month', paymentOffset: 5, cutOffDays: 5 },
  compareToFloor(input) {
    if (input.currency !== input.floor.currency) return { state: 'needs_review', reason: 'needs_review' };
    const result = compareAcrossUnits({
      amount: input.amount,
      payUnit: input.payUnit,
      weeklyHours: input.weeklyHours,
      floor: input.floor.amount,
      floorHours: input.floor.weeklyHours,
      factors: FACTORS,
    });
    if (result === null) return { state: 'not_checked', reason: 'unsupported' };
    const floor = { amount: input.floor.amount, currency: input.floor.currency, weeklyHours: input.floor.weeklyHours, comparedAmount: result.compared, source: input.floor.source };
    return result.reaches ? { state: 'at_or_above', floor } : { state: 'below', floor, exception: false };
  },
};

/** Brazilian Pay Units, monthly schedules and the floor comparison across units. */
export const brPayStatutory = implementPort(br, payStatutoryPort, statutory);
