import { describe, expect, it } from 'vitest';
import { type CellFigures, atLeast, deltaOf, dropsOf, enpsDelta, reached, stagesBetween, themeDelta, themeScore } from './compare';

const exact = (n: number) => ({ exact: n });
const range = (from: number, below: number | null) => ({ from, below });

const cell = (match: string, favourable: Record<string, number>, enps: number | null, answered = exact(40)): CellFigures => ({ match, answered, favourable, enps });

describe('the delta rule', () => {
  it('is the whole difference of two released values, and nothing when either is missing', () => {
    expect(deltaOf({ value: 62, answered: exact(40) }, { value: 70, answered: exact(40) })).toEqual({ points: -8, small: false });
    expect(deltaOf({ value: null, answered: exact(40) }, { value: 70, answered: exact(40) })).toBeNull();
    expect(deltaOf({ value: 62, answered: exact(40) }, { value: null, answered: exact(40) })).toBeNull();
  });

  it('is a small change under 5 points when both cells have 30 or more answers, under 10 otherwise', () => {
    expect(deltaOf({ value: 66, answered: exact(30) }, { value: 70, answered: exact(31) })).toEqual({ points: -4, small: true });
    expect(deltaOf({ value: 65, answered: exact(30) }, { value: 70, answered: exact(31) })).toEqual({ points: -5, small: false });
    // One cell under 30 answers: the looser threshold.
    expect(deltaOf({ value: 61, answered: exact(29) }, { value: 70, answered: exact(31) })).toEqual({ points: -9, small: true });
    expect(deltaOf({ value: 60, answered: exact(29) }, { value: 70, answered: exact(31) })).toEqual({ points: -10, small: false });
  });

  it('counts a range as 30 or more answers only when its lower bound is', () => {
    expect(atLeast(range(50, 100), 30)).toBe(true);
    expect(atLeast(range(20, 50), 30)).toBe(false);
    expect(atLeast(exact(30), 30)).toBe(true);
    expect(atLeast(null, 30)).toBe(false);
    expect(deltaOf({ value: 66, answered: range(20, 50) }, { value: 70, answered: exact(80) })).toEqual({ points: -4, small: true });
  });

  it('does not compare published values unless both cells have at least 10 answers', () => {
    const current = { value: 40, answered: range(5, 10) };
    const previous = { value: 80, answered: exact(10) };
    expect(deltaOf(current, previous)).toBeNull();
    expect(deltaOf(previous, current)).toBeNull();
  });

  it('compares a Theme over the items both Rounds asked, only where each is shown in both cells', () => {
    const now = cell('a', { b_workload_1: 40, b_workload_2: 60, b_workload_9: 10 }, null);
    const before = cell('a', { b_workload_1: 50, b_workload_2: 70 }, null);
    expect(themeScore(now, ['b_workload_1', 'b_workload_2'])).toBe(50);
    expect(themeDelta(now, before, ['b_workload_1', 'b_workload_2', 'b_workload_9'], ['b_workload_1', 'b_workload_2'])).toEqual({ points: -10, small: false });
    // An item hidden (band only, under 10 answers) in one cell: no comparison.
    const thin = cell('a', { b_workload_1: 40 }, null);
    expect(themeDelta(thin, before, ['b_workload_1', 'b_workload_2'], ['b_workload_1', 'b_workload_2'])).toBeNull();
    // No item in common: no comparison.
    expect(themeDelta(now, before, ['b_workload_9'], ['b_workload_1'])).toBeNull();
  });

  it('rounds a Theme score half up from whole shares', () => {
    expect(themeScore({ favourable: { a: 50, b: 51 } }, ['a', 'b'])).toBe(51);
    expect(themeScore({ favourable: {} }, [])).toBeNull();
  });

  it('compares eNPS only where it is shown in both cells', () => {
    expect(enpsDelta(cell('a', {}, 12), cell('a', {}, 27))).toEqual({ points: -15, small: false });
    expect(enpsDelta(cell('a', {}, null), cell('a', {}, 27))).toBeNull();
  });
});

describe('the Drop Signal conditions', () => {
  const themes = [{ theme: 'workload', items: ['b_workload_1', 'b_workload_2'] }, { theme: 'manager', items: ['b_manager_1'] }];

  it('signals eNPS down 15 or more and a Theme down 10 or more, per cell with the same composition', () => {
    const drops = dropsOf({
      current: [cell('total', { b_workload_1: 40, b_workload_2: 60, b_manager_1: 70 }, 10), cell('plant', { b_workload_1: 50, b_workload_2: 50, b_manager_1: 71 }, 20)],
      previous: [cell('total', { b_workload_1: 50, b_workload_2: 70, b_manager_1: 75 }, 25), cell('plant', { b_workload_1: 55, b_workload_2: 54, b_manager_1: 80 }, 34)],
      currentThemes: themes,
      previousThemes: themes,
    });
    expect(drops).toEqual([
      { match: 'total', metric: 'enps', previous: 25, current: 10 },
      { match: 'total', metric: 'workload', previous: 60, current: 50 },
    ]);
  });

  it('stays silent short of the thresholds, for a cell not in both Rounds, and for a cell hidden in either', () => {
    const drops = dropsOf({
      current: [
        cell('total', { b_workload_1: 51, b_workload_2: 70, b_manager_1: 71 }, 11),
        cell('new-group', { b_workload_1: 0, b_workload_2: 0, b_manager_1: 0 }, -100),
        cell('thin', {}, null),
        cell('too-few', { b_manager_1: 0 }, -100, exact(9)),
      ],
      previous: [
        cell('total', { b_workload_1: 60, b_workload_2: 70, b_manager_1: 80 }, 25),
        cell('thin', { b_workload_1: 90, b_workload_2: 90, b_manager_1: 90 }, 80),
        cell('too-few', { b_manager_1: 90 }, 80),
      ],
      currentThemes: themes,
      previousThemes: themes,
    });
    // eNPS down 14, workload down 4 (over both items), manager down 9: nothing.
    expect(drops).toEqual([]);
  });

  it('compares a Theme only when the previous Round asked it', () => {
    const drops = dropsOf({
      current: [cell('total', { b_workload_1: 0, b_workload_2: 0, b_manager_1: 0 }, null)],
      previous: [cell('total', { b_manager_1: 90 }, null)],
      currentThemes: themes,
      previousThemes: [{ theme: 'manager', items: ['b_manager_1'] }],
    });
    expect(drops).toEqual([{ match: 'total', metric: 'manager', previous: 90, current: 0 }]);
  });
});

describe('the sharing stages', () => {
  it('moves only forward, recording every stage on the way', () => {
    expect(stagesBetween('owners', 'managers')).toEqual(['leadership', 'managers']);
    expect(stagesBetween('managers', 'leadership')).toEqual([]);
    expect(stagesBetween('everyone', 'everyone')).toEqual([]);
    expect(reached('managers', 'leadership')).toBe(true);
    expect(reached('leadership', 'managers')).toBe(false);
  });
});
