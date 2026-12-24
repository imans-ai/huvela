import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { distribution, isStale, place } from './matrix';

describe('calibration projections', () => {
  it('derives the cell from both labels, including many-to-one mappings', () => {
    const definition = { columns: [{ code: 'steady', labels: ['meets', 'exceeds'] }], rows: [{ code: 'growth', labels: ['expand'] }], cells: [] };
    expect(place(definition, 'exceeds', 'expand')).toEqual({ state: 'placed', column: 'steady', row: 'growth' });
    expect(place(definition, 'exceeds', null)).toEqual({ state: 'unplaced' });
  });

  it('becomes stale after 18 calendar months, including clamped month ends', () => {
    const released = LocalDate.parse('2025-08-31');
    expect(isStale(released, LocalDate.parse('2027-02-28'))).toBe(false);
    expect(isStale(released, LocalDate.parse('2027-03-01'))).toBe(true);
  });

  it('compares actual counts and shares with the optional guideline', () => {
    expect(distribution(['steady', 'growth'], ['steady', 'steady', null], { steady: 40, growth: 60 })).toEqual([
      { code: 'steady', count: 2, actual: 100, guideline: 40 },
      { code: 'growth', count: 0, actual: 0, guideline: 60 },
    ]);
  });
});
