import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../time';
import { bucketHolding, bucketOf, bucketsOf, comparedPeriod, referenceDate } from './periods';

const day = (text: string) => LocalDate.parse(text);
const period = (from: string, to: string) => ({ from: day(from), to: day(to) });

describe('bucketing', () => {
  it('cuts a period into calendar months, clipped to the period', () => {
    const buckets = bucketsOf(period('2026-01-15', '2026-03-31'), 'month');
    expect(buckets.map(bucket => [bucket.key, bucket.from, bucket.to, bucket.days])).toEqual([
      ['2026-01', '2026-01-15', '2026-01-31', 17],
      ['2026-02', '2026-02-01', '2026-02-28', 28],
      ['2026-03', '2026-03-01', '2026-03-31', 31],
    ]);
  });

  it('cuts calendar quarters and years, and keeps the whole period as one total', () => {
    expect(bucketsOf(period('2025-11-01', '2026-04-30'), 'quarter').map(bucket => bucket.key)).toEqual(['2025-Q4', '2026-Q1', '2026-Q2']);
    expect(bucketsOf(period('2024-03-01', '2026-02-28'), 'year').map(bucket => [bucket.key, bucket.days])).toEqual([['2024', 306], ['2025', 365], ['2026', 59]]);
    expect(bucketsOf(period('2024-02-01', '2024-02-29'), 'total')).toEqual([{ key: 'total', from: '2024-02-01', to: '2024-02-29', days: 29 }]);
  });

  it('places a date and a whole period, and reads a stock on the bucket\'s last day', () => {
    const buckets = bucketsOf(period('2026-01-01', '2026-06-30'), 'quarter');
    expect(bucketOf(buckets, day('2026-05-10'))?.key).toBe('2026-Q2');
    expect(bucketOf(buckets, day('2026-07-01'))).toBeNull();
    expect(bucketHolding(buckets, period('2026-02-01', '2026-02-28'))?.key).toBe('2026-Q1');
    expect(bucketHolding(buckets, period('2026-03-01', '2026-04-30'))).toBeNull();
    expect(referenceDate(buckets[0]!)).toBe('2026-03-31');
  });

  it('refuses a period that ends before it starts', () => {
    expect(() => bucketsOf(period('2026-02-01', '2026-01-31'), 'month')).toThrow(RangeError);
  });

  it('compares with the months just before, or the same dates a year earlier', () => {
    expect(comparedPeriod(period('2026-01-01', '2026-03-31'), 'previous_period')).toEqual(period('2025-10-01', '2025-12-31'));
    expect(comparedPeriod(period('2026-03-01', '2026-03-31'), 'previous_period')).toEqual(period('2026-02-01', '2026-02-28'));
    expect(comparedPeriod(period('2026-03-10', '2026-03-19'), 'previous_period')).toEqual(period('2026-02-28', '2026-03-09'));
    expect(comparedPeriod(period('2024-02-01', '2024-02-29'), 'same_period_last_year')).toEqual(period('2023-02-01', '2023-02-28'));
  });
});
