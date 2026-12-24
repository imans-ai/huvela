import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../../kernel/time';
import { headcountDays } from './headcount';

describe('the days a headcount trend is counted on', () => {
  it('takes the last day of each earlier month and today for the current one', () => {
    expect(headcountDays(LocalDate.parse('2026-03-14'), 4)).toEqual([
      { month: '2025-12', on: '2025-12-31' },
      { month: '2026-01', on: '2026-01-31' },
      { month: '2026-02', on: '2026-02-28' },
      { month: '2026-03', on: '2026-03-14' },
    ]);
  });

  it('counts twelve months across a leap February', () => {
    const days = headcountDays(LocalDate.parse('2028-12-31'), 12);
    expect(days).toHaveLength(12);
    expect(days[0]).toEqual({ month: '2028-01', on: '2028-01-31' });
    expect(days[1]).toEqual({ month: '2028-02', on: '2028-02-29' });
    expect(days[11]).toEqual({ month: '2028-12', on: '2028-12-31' });
  });

  it('refuses a trend of no months', () => {
    expect(() => headcountDays(LocalDate.parse('2026-03-14'), 0)).toThrow(RangeError);
  });
});
