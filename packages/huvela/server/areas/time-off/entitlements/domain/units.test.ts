import { describe, expect, it } from 'vitest';
import { LocalDate, LocalTime } from '../../../../kernel/time';
import { Quantity } from './quantity';
import { type DayFacts, countPeriods, hoursBetween, periodProblems, periodsOverlap } from './units';

const d = (text: string) => LocalDate.parse(text);
const time = (text: string) => LocalTime.parse(text);

/** A working week of eight hours a day with Wednesday 2 December 2026 a holiday. */
function week(): Map<LocalDate, DayFacts> {
  const facts = new Map<LocalDate, DayFacts>();
  for (let date = d('2026-11-30'); date <= d('2026-12-06'); date = LocalDate.addDays(date, 1)) {
    const weekend = LocalDate.dayOfWeek(date) >= 6;
    const holiday = date === d('2026-12-02');
    facts.set(date, { date, working: !weekend && !holiday, scheduledHours: weekend || holiday ? Quantity.zero : Quantity.of(8), holiday, source: 'calendar_assumed' });
  }
  return facts;
}

describe('counting a period in its unit', () => {
  const whole = { startsOn: d('2026-11-30'), endsOn: d('2026-12-06'), dayPart: 'full' as const };

  it('counts every date in calendar days, without needing the facts of each date', () => {
    expect(countPeriods('calendar_days', [whole], new Map())).toMatchObject({ state: 'known', quantity: '7', assumed: false });
  });

  it('skips the days off and the holiday in working days, and says the calendar was assumed', () => {
    expect(countPeriods('working_days', [whole], week())).toMatchObject({ state: 'known', quantity: '4', assumed: true });
  });

  it('counts the scheduled hours of an hours type, a half day as half of the day\'s share, and an interval by its length', () => {
    expect(countPeriods('hours', [whole], week())).toMatchObject({ quantity: '32' });
    expect(countPeriods('working_days', [{ startsOn: d('2026-12-01'), endsOn: d('2026-12-01'), dayPart: 'first_half' }], week())).toMatchObject({ quantity: '0.5' });
    expect(countPeriods('hours', [{ startsOn: d('2026-12-01'), endsOn: d('2026-12-01'), dayPart: 'interval', startTime: time('09:00'), endTime: time('11:30') }], week())).toMatchObject({ quantity: '2.5' });
    expect(countPeriods('working_days', [{ startsOn: d('2026-12-01'), endsOn: d('2026-12-01'), dayPart: 'interval', startTime: time('08:00'), endTime: time('10:00') }], week())).toMatchObject({ quantity: '0.25' });
  });

  it('answers unknown, never zero, when a date has no facts', () => {
    const facts = week();
    facts.delete(d('2026-12-03'));
    expect(countPeriods('working_days', [whole], facts)).toEqual({ state: 'unknown', unit: 'working_days', missing: ['2026-12-03'] });
  });
});

describe('the shape of a period', () => {
  it('names what is wrong', () => {
    expect(periodProblems({ startsOn: d('2026-12-02'), endsOn: d('2026-12-01'), dayPart: 'full' }, { partialAllowed: true })).toEqual(['ends_before_start']);
    expect(periodProblems({ startsOn: d('2026-12-01'), endsOn: d('2026-12-02'), dayPart: 'first_half' }, { partialAllowed: false })).toEqual(['partial_not_allowed', 'partial_spans_days']);
    expect(periodProblems({ startsOn: d('2026-12-01'), endsOn: d('2026-12-01'), dayPart: 'interval', startTime: time('10:00'), endTime: time('09:00') }, { partialAllowed: true })).toEqual(['interval_ends_before_start']);
    expect(hoursBetween(time('08:15'), time('12:00'))).toBe('3.75');
  });

  it('tells overlapping periods: whole days by date, partial days by part or interval', () => {
    const day = (dayPart: 'full' | 'first_half' | 'second_half') => ({ startsOn: d('2026-12-01'), endsOn: d('2026-12-01'), dayPart });
    expect(periodsOverlap(day('full'), { startsOn: d('2026-11-28'), endsOn: d('2026-12-01'), dayPart: 'full' })).toBe(true);
    expect(periodsOverlap(day('first_half'), day('second_half'))).toBe(false);
    expect(periodsOverlap(day('first_half'), day('first_half'))).toBe(true);
    const interval = (from: string, to: string) => ({ startsOn: d('2026-12-01'), endsOn: d('2026-12-01'), dayPart: 'interval' as const, startTime: time(from), endTime: time(to) });
    expect(periodsOverlap(interval('09:00', '10:00'), interval('10:00', '11:00'))).toBe(false);
    expect(periodsOverlap(interval('09:00', '10:30'), interval('10:00', '11:00'))).toBe(true);
  });
});
