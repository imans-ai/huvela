import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../../kernel/time';
import {
  type ReleaseMember, categoriesOf, decideRelease, differsTooLittleFromParent, parseDimension, periodClosed, quarterPeriod, standingReason, yearPeriod,
} from './releases';

const people = (prefix: string, count: number, category: string, by: string | null = null): ReleaseMember[] =>
  Array.from({ length: count }, (_, index) => ({ personId: `${prefix}${index}`, category, by }));

const race = parseDimension('self_identification.race')!;
const RACE = categoriesOf(race);

describe('dimensions and periods', () => {
  it('parses the two sources and refuses anything else', () => {
    expect(parseDimension('self_identification.race')).toEqual({ source: 'self_identification', code: 'self_identification.race', question: 'race' });
    expect(parseDimension('statutory_declaration.disability')).toEqual({ source: 'statutory_declaration', code: 'statutory_declaration.disability', field: 'disability' });
    expect(parseDimension('self_identification.religion')).toBeNull();
    expect(parseDimension('personal_identity.sex')).toBeNull();
    expect(parseDimension('statutory_declaration.race.extra')).toBeNull();
  });

  it('gives every dimension the categories declined and not asked', () => {
    expect(RACE).toEqual(['white', 'black', 'brown', 'asian', 'indigenous', 'another', 'declined', 'not_asked']);
    expect(categoriesOf(parseDimension('statutory_declaration.race')!, ['1', '2'])).toEqual(['1', '2', 'declined', 'not_asked']);
  });

  it('reads quarters and years, closed once their last day has passed', () => {
    expect(quarterPeriod('2026-Q3')).toEqual({ code: '2026-Q3', from: '2026-07-01', until: '2026-09-30' });
    expect(quarterPeriod('2026-Q1')?.until).toBe('2026-03-31');
    expect(quarterPeriod('2026-Q5')).toBeNull();
    expect(yearPeriod('2025')).toEqual({ code: '2025', from: '2025-01-01', until: '2025-12-31' });
    expect(yearPeriod('25')).toBeNull();
    expect(periodClosed(quarterPeriod('2026-Q3')!, LocalDate.parse('2026-10-01'))).toBe(true);
    expect(periodClosed(quarterPeriod('2026-Q3')!, LocalDate.parse('2026-09-30'))).toBe(false);
  });
});

describe('decideRelease', () => {
  it('shows cells at the minimum, hides smaller and empty ones without a number, and protects them by complementary suppression', () => {
    const members = [...people('w', 7, 'white'), ...people('b', 6, 'brown'), ...people('d', 2, 'declined')];
    const result = decideRelease({ members, categories: RACE, crossed: false });
    expect(result.outcome).toBe('released');
    expect(result.minimum).toBe(5);
    const cell = (category: string | null) => result.cells.find(item => item.category === category && item.by === null)!;
    expect(cell(null)).toMatchObject({ decision: 'shown', count: 15 });
    expect(cell('declined')).toMatchObject({ decision: 'hidden', reason: 'below_minimum', count: null });
    expect(cell('black')).toMatchObject({ decision: 'hidden', count: null });
    // Two hidden Persons alone would be recovered from the total: the smallest shown cell goes too.
    expect(cell('brown')).toMatchObject({ decision: 'hidden', count: null });
    expect(cell('white')).toMatchObject({ decision: 'shown', count: 7 });
    expect(result.cells.filter(item => item.decision === 'hidden').every(item => item.count === null)).toBe(true);
  });

  it('is insufficient when the total is below the minimum', () => {
    const result = decideRelease({ members: people('w', 4, 'white'), categories: RACE, crossed: false });
    expect(result.outcome).toBe('insufficient');
    expect(result.cells.every(item => item.decision === 'hidden' && item.count === null)).toBe(true);
  });

  it('crosses with an open dimension and keeps every pair a cell', () => {
    const members = [...people('a', 6, 'white', 'le-a'), ...people('b', 6, 'brown', 'le-a'), ...people('c', 6, 'white', 'le-b'), ...people('d', 6, 'brown', 'le-b')];
    const result = decideRelease({ members, categories: RACE, crossed: true });
    expect(result.cells.find(item => item.category === 'white' && item.by === 'le-a')).toMatchObject({ decision: 'shown', count: 6 });
    expect(result.cells.find(item => item.category === 'asian' && item.by === 'le-b')).toMatchObject({ decision: 'hidden', count: null });
    expect(result.cells).toHaveLength(1 + RACE.length + 2 + RACE.length * 2);
  });

  it('hides a small cell whose own members changed by fewer than the minimum since the previous release', () => {
    const before = [...people('w', 10, 'white'), ...people('b', 8, 'brown')];
    const now = [...before.slice(0, 10), ...before.slice(10, 16), ...people('n', 7, 'black')];
    const result = decideRelease({ members: now, categories: RACE, crossed: false, previous: before });
    expect(result.cells.find(item => item.category === 'white')).toMatchObject({ decision: 'shown', count: 10 });
    expect(result.cells.find(item => item.category === 'brown')).toMatchObject({ decision: 'hidden', reason: 'membership_change' });
    // Alone, the hidden brown cell would be the total less the others: the smallest shown cell goes too.
    expect(result.cells.find(item => item.category === 'black')).toMatchObject({ decision: 'hidden', reason: 'complementary' });
    expect(result.cells.find(item => item.category === null)).toMatchObject({ decision: 'shown', count: 23 });
  });
});

describe('between releases and scopes', () => {
  it('lets an earlier release stand for the same Persons or a change of fewer than the minimum', () => {
    expect(standingReason(['a', 'b', 'c'], ['c', 'b', 'a'])).toBe('unchanged');
    expect(standingReason(['a', 'b', 'c'], ['a', 'b', 'c', 'd'])).toBe('small_change');
    expect(standingReason(['a', 'b', 'c', 'd'], ['a', 'b', 'e', 'f'])).toBe('small_change');
    expect(standingReason(['a', 'b'], ['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toBeNull();
  });

  it('withholds a scope whose parent has between one and four Persons more in a category', () => {
    const scope = [...people('w', 6, 'white'), ...people('b', 6, 'brown')];
    expect(differsTooLittleFromParent(scope, scope)).toBe(false);
    expect(differsTooLittleFromParent(scope, [...scope, ...people('x', 5, 'white'), ...people('y', 5, 'brown')])).toBe(false);
    expect(differsTooLittleFromParent(scope, [...scope, ...people('x', 5, 'white'), ...people('y', 1, 'brown')])).toBe(true);
    expect(differsTooLittleFromParent(scope, [...scope, ...people('x', 2, 'black')])).toBe(true);
  });
});
