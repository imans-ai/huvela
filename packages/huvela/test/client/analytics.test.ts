/**
 * The analytics client's pure helpers (`app/kernel/analytics/cells.ts`): totals in bucket order, a
 * value in its unit, the reason a cell has no value (never a zero), the rows and gaps of a trend,
 * and whole-month periods.
 */
import { describe, expect, it } from 'vitest';
import { formatValue, lastMonths, latestTotal, monthsPeriod, reasonKey, totalsOf, trendOf } from '../../app/kernel/analytics/cells';
import type { MetricCell } from '../../app/kernel/analytics/types';

const cell = (bucket: string, value: number | null, extra: Partial<MetricCell> = {}): MetricCell => ({
  key: `${bucket}${JSON.stringify(extra.coordinates ?? {})}`,
  bucket,
  from: `${bucket}-01`,
  to: `${bucket}-28`,
  coordinates: {},
  state: value === null ? 'suppressed' : 'value',
  value,
  reason: value === null ? 'below_minimum' : null,
  provisional: false,
  components: value === null ? null : { numerator: value, denominator: null, days: null },
  ...extra,
});

const evaluation = {
  cells: [cell('2026-08', 7), cell('2026-08', 3, { coordinates: { unit: 'u1' } }), cell('2026-09', null), cell('2026-10', 6, { provisional: true })],
};

describe('the analytics client helpers', () => {
  it('keeps the totals in bucket order, and the last one for a number tile', () => {
    expect(totalsOf(evaluation).map(item => item.bucket)).toEqual(['2026-08', '2026-09', '2026-10']);
    expect(latestTotal(evaluation)?.value).toBe(6);
    expect(latestTotal({ cells: [] })).toBeNull();
  });

  it('formats a value in its unit and locale', () => {
    expect(formatValue(14.7076, 'percent', 'en')).toBe('14.7%');
    expect(formatValue(1234, 'count', 'pt-BR')).toBe('1.234');
    expect(formatValue(2.5, 'fte', 'en')).toBe('2.5');
  });

  it('says why a cell has no value', () => {
    expect(reasonKey(cell('2026-09', null))).toBe('huvela.analytics.reasons.below_minimum');
    expect(reasonKey({ state: 'timeout', reason: null })).toBe('huvela.analytics.cell_states.timeout');
    expect(reasonKey(cell('2026-08', 7))).toBeNull();
  });

  it('draws a gap, never a zero, where a total has no value', () => {
    const trend = trendOf(evaluation);
    expect(trend.rows).toEqual([{ bucket: '2026-08', value: 7 }, { bucket: '2026-09', value: null }, { bucket: '2026-10', value: 6 }]);
    expect(trend.gaps).toEqual([{ index: '2026-09', key: 'value', state: 'suppressed', reason: 'below_minimum' }]);
  });

  it('makes periods of whole months', () => {
    expect(monthsPeriod('2026-01', '2026-02')).toEqual({ from: '2026-01-01', to: '2026-02-28' });
    expect(monthsPeriod('2024-02', '2023-12')).toEqual({ from: '2023-12-01', to: '2024-02-29' });
    expect(lastMonths('2026-11-14', 12)).toEqual({ from: '2025-12-01', to: '2026-11-30' });
  });
});
