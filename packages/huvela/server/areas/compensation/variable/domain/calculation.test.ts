import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { calculate, proration } from './calculation';

describe('award calculation', () => {
  const row = { key: 'a', grade: 'G1', imported: '123.45', target: '1000', results: { goal: '0.75' } };

  it('looks up flat awards by grade and preserves imported instructions', () => {
    expect(calculate('BRL', { kind: 'flat_amount', byGrade: { G1: '300' } }, [row])).toEqual([{ key: 'a', amount: '300.00', missing: [] }]);
    expect(calculate('BRL', { kind: 'imported_amount' }, [row])).toEqual([{ key: 'a', amount: '123.45', missing: [] }]);
  });

  it('interpolates before weighting, caps before proration and preserves null results', () => {
    const shape = {
      kind: 'target_x_curve',
      cap: '0.6',
      measures: [{ code: 'goal', weight: '1', curve: [{ at: '0.5', payout: '0.4' }, { at: '1', payout: '1' }] }],
    } as const;
    expect(calculate('BRL', shape, [{ ...row, fraction: [1, 2] }, { ...row, key: 'b', results: { goal: null } }])).toEqual([
      { key: 'a', amount: '300.00', missing: [] },
      { key: 'b', amount: null, missing: ['goal'] },
    ]);
    expect(calculate('BRL', { ...shape, cap: '2' }, [row])[0]?.amount).toBe('700.00');
  });

  it('allocates the entire pool, with deterministic ties at the minor unit', () => {
    expect(calculate('BRL', { kind: 'pool_distribution', amount: '100', split: 'target' }, [
      { ...row, key: 'b', target: '2' }, { ...row, target: '1' },
    ])).toEqual([{ key: 'a', amount: '33.33', missing: [] }, { key: 'b', amount: '66.67', missing: [] }]);
  });

  it('prorates by inclusive days or months touched', () => {
    const date = LocalDate.parse;
    const period = { from: date('2026-01-01'), to: date('2026-03-31') };
    expect(proration('days', period, { from: date('2026-03-01'), to: period.to })).toEqual([31, 90]);
    expect(proration('months', period, { from: date('2026-02-15'), to: period.to })).toEqual([2, 3]);
  });
});
