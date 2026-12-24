import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { activeOn, allocate, monthEnd, signedStock } from './cost';

const day = LocalDate.parse;

describe('people cost arithmetic', () => {
  it('uses the new segment on its first day and the full leap-month denominator', () => {
    const old = { from: day('2024-02-01'), to: day('2024-02-14') };
    expect(activeOn(old, day('2024-02-14'))).toBe(true);
    expect(activeOn(old, day('2024-02-15'))).toBe(false);
    expect(monthEnd(day('2024-02-01'))).toBe('2024-02-29');
  });

  it('keeps an unallocated remainder', () => {
    expect(allocate([{ key: 'maintenance', share: '0.6' }]).map(({ key, share }) => [key, share.toDecimalString()])).toEqual([
      ['maintenance', '0.6'], [null, '0.4'],
    ]);
  });

  it('uses signed month-end stock and preserves an absent target', () => {
    expect(signedStock([{ kind: 'existing', plannedFte: '4.5' }, { kind: 'reduction', plannedFte: '1.25' }])).toBe('3.25');
    expect(signedStock([{ kind: 'addition', plannedFte: null }])).toBeNull();
  });
});
