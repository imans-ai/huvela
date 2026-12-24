import { describe, expect, it } from 'vitest';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { type CelebrationCandidate, celebrationsIn, dayInYear, scopePredicates, weekOf } from './celebrations';

const day = LocalDate.parse;
const id = (n: number) => `a0000000-0000-7000-8000-00000000000${n}` as Id;

const candidate = (n: number, overrides: Partial<CelebrationCandidate> = {}): CelebrationCandidate => ({
  personId: id(n),
  serviceFrom: null,
  birthday: null,
  anniversary: 'shown',
  linked: true,
  listed: true,
  ...overrides,
});

describe('Celebrations in a window', () => {
  it('show a published birthday by day and month and work anniversaries of one year or more', () => {
    const found = celebrationsIn({
      from: day('2026-11-16'),
      to: day('2026-11-22'),
      candidates: [
        candidate(1, { birthday: { month: 11, day: 18 } }),
        candidate(2, { serviceFrom: day('2021-11-17') }),
        candidate(3, { serviceFrom: day('2026-11-16') }),
        candidate(4, { serviceFrom: day('2019-11-20'), anniversary: 'hidden_number' }),
      ],
    });
    expect(found).toEqual([
      { kind: 'work_anniversary', personId: id(2), on: '2026-11-17', years: 5 },
      { kind: 'birthday', personId: id(1), on: '2026-11-18', years: null },
      { kind: 'work_anniversary', personId: id(4), on: '2026-11-20', years: null },
    ]);
  });

  it('leave out people without a Host User, people the Directory does not list and anniversaries switched off', () => {
    const found = celebrationsIn({
      from: day('2026-11-16'),
      to: day('2026-11-22'),
      candidates: [
        candidate(1, { birthday: { month: 11, day: 18 }, linked: false }),
        candidate(2, { birthday: { month: 11, day: 18 }, listed: false }),
        candidate(3, { serviceFrom: day('2021-11-17'), anniversary: 'off' }),
        candidate(4, { serviceFrom: day('2021-11-17'), birthday: { month: 11, day: 19 } }),
      ],
    });
    expect(found.map(item => [item.kind, item.personId])).toEqual([['work_anniversary', id(4)], ['birthday', id(4)]]);
  });

  it('cross a year end and keep 29 February on 28 February in a common year', () => {
    expect(dayInYear(2027, 2, 29)).toBe('2027-02-28');
    expect(dayInYear(2028, 2, 29)).toBe('2028-02-29');
    const found = celebrationsIn({
      from: day('2026-12-30'),
      to: day('2027-03-01'),
      candidates: [candidate(1, { birthday: { month: 1, day: 2 } }), candidate(2, { serviceFrom: day('2024-02-29') })],
    });
    expect(found).toEqual([
      { kind: 'birthday', personId: id(1), on: '2027-01-02', years: null },
      { kind: 'work_anniversary', personId: id(2), on: '2027-02-28', years: 3 },
    ]);
  });
});

describe('the Celebration audience', () => {
  it('is the viewer’s unit, Establishment or the whole Organization, and nobody without a place', () => {
    const viewer = { unitIds: [id(1), id(1)], establishmentIds: [id(2)] };
    expect(scopePredicates('unit', viewer)).toEqual([{ kind: 'unit', values: [id(1)], descendants: false }]);
    expect(scopePredicates('establishment', viewer)).toEqual([{ kind: 'establishment', values: [id(2)] }]);
    expect(scopePredicates('organization', viewer)).toEqual([]);
    expect(scopePredicates('organization', null)).toBeNull();
    expect(scopePredicates('unit', { unitIds: [], establishmentIds: [id(2)] })).toBeNull();
  });

  it('reads "this week" from Monday to Sunday', () => {
    expect(weekOf(day('2026-11-14'))).toEqual({ from: '2026-11-09', to: '2026-11-15' });
    expect(weekOf(day('2026-11-16'))).toEqual({ from: '2026-11-16', to: '2026-11-22' });
  });
});
