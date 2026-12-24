/**
 * Which `pay.statutory` answers for a Legal Entity's country on a date: the pack's implementation,
 * or, for a country whose pack implements none (every `generic` country), the records-only
 * defaults: every Pay Unit and frequency, a monthly default schedule paid on the last day, and a
 * floor only where a Company Policy sets one (compared by calendar months).
 */
import { HuvelaError } from '../../../kernel/errors';
import { portFor } from '../../../kernel/country';
import type { LocalDate } from '../../../kernel/time';
import { PAY_UNITS, SCHEDULE_FREQUENCIES } from './domain/base-pay';
import { type FloorComparison, type PayStatutoryPort, type UnitFactors, compareAcrossUnits, payStatutoryPort } from './ports';

/** What a country with no pack counts a month as: 52 weeks in twelve months, five working days a week. */
const CALENDAR_FACTORS: UnitFactors = { hourlyWeeksPerMonth: 4.3333, dailyPerMonth: 21.6667, weeklyPerMonth: 4.3333, fortnightlyPerMonth: 2.1667 };

const RECORDS_ONLY: PayStatutoryPort = Object.freeze({
  allowedUnits: () => PAY_UNITS,
  scheduleFrequencies: SCHEDULE_FREQUENCIES,
  defaultSchedule: Object.freeze({ frequency: 'monthly' as const, paymentRule: 'period_end' as const, paymentOffset: 0, cutOffDays: 5 }),
  compareToFloor(input: FloorComparison) {
    if (input.currency !== input.floor.currency) return { state: 'needs_review' as const, reason: 'needs_review' as const };
    const result = compareAcrossUnits({
      amount: input.amount,
      payUnit: input.payUnit,
      weeklyHours: input.weeklyHours,
      floor: input.floor.amount,
      floorHours: input.floor.weeklyHours,
      factors: CALENDAR_FACTORS,
    });
    if (result === null) return { state: 'not_checked' as const, reason: 'unsupported' as const };
    const floor = { amount: input.floor.amount, currency: input.floor.currency, weeklyHours: input.floor.weeklyHours, comparedAmount: result.compared, source: input.floor.source };
    return result.reaches ? { state: 'at_or_above' as const, floor } : { state: 'below' as const, floor, exception: false };
  },
});

/** The serving implementation and whether the country is served records only. */
export function statutoryFor(country: string, date: LocalDate): { readonly port: PayStatutoryPort; readonly recordsOnly: boolean } {
  try {
    return { port: portFor({ country }, payStatutoryPort, date), recordsOnly: false };
  }
  catch (error) {
    if (error instanceof HuvelaError && error.code === 'unsupported') return { port: RECORDS_ONLY, recordsOnly: true };
    throw error;
  }
}
