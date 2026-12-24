/**
 * The pure helpers of the visual primitives (`app/kernel/visual`): which Dataviz token paints each
 * series, values to bins with fixed thresholds, the geometry of a range bar, the rows of a
 * before-and-after pane, the layout of a segmented bar and the keyboard moves of a legend and a
 * grid.
 */
import { describe, expect, it } from 'vitest';
import { binOf, binRanges, binToken, defineBins } from '../../app/kernel/visual/bins';
import { CATEGORICAL_TOKENS, PROJECTION_TOKEN, chartVariables, dashedPositions, seriesTokens, toneToken } from '../../app/kernel/visual/chart-tokens';
import { changedTotal, diffGroups, rowChanged } from '../../app/kernel/visual/diff-rows';
import { rangeGeometry } from '../../app/kernel/visual/range-geometry';
import { gridNeighbour, nextKey, segmentLayout } from '../../app/kernel/visual/segments';

describe('chart tokens', () => {
  it('gives series the categorical tokens in order', () => {
    expect(seriesTokens(['a', 'b', 'c']).map(item => item.token)).toEqual(['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)']);
  });

  it('draws a projection in the neutral token without using up a categorical one', () => {
    const tokens = seriesTokens(['actual', 'forecast', 'target'], ['forecast']);
    expect(tokens.map(item => item.token)).toEqual(['var(--chart-1)', PROJECTION_TOKEN, 'var(--chart-2)']);
    expect(tokens[1]).toMatchObject({ projection: true, position: 2 });
    expect(dashedPositions(tokens)).toBe('2');
    expect(PROJECTION_TOKEN).not.toMatch(/projection|coral/);
  });

  it('shares the "Other" token past eight series', () => {
    const keys = Array.from({ length: 10 }, (_, index) => `s${index}`);
    const tokens = seriesTokens(keys).map(item => item.token);
    expect(tokens.slice(0, 8)).toEqual([...CATEGORICAL_TOKENS]);
    expect(tokens.slice(8)).toEqual(['var(--chart-8)', 'var(--chart-8)']);
  });

  it('maps the chart library variables and tones onto the Dataviz tokens only', () => {
    expect(chartVariables()).toEqual(Object.fromEntries(CATEGORICAL_TOKENS.map((token, index) => [`--ui-chart-${index + 1}`, token])));
    expect(toneToken('chart-4')).toBe('var(--chart-4)');
    expect(toneToken('comparison')).toBe(PROJECTION_TOKEN);
    for (const token of [...Object.values(chartVariables()), toneToken('chart-1')]) expect(token).toMatch(/^var\(--chart-[a-z0-9-]+\)$/);
  });
});

describe('bins', () => {
  const bins = defineBins([10, 20, 40, 80]);

  it('places a value in the bin its threshold opens', () => {
    expect([0, 9.99, 10, 19, 20, 39, 40, 80, 1000].map(value => binOf(value, bins))).toEqual([1, 1, 2, 2, 3, 3, 4, 5, 5]);
    expect(binOf(-5, bins)).toBe(1);
  });

  it('has no bin for a missing value', () => {
    expect(binOf(null, bins)).toBeNull();
    expect(binOf(undefined, bins)).toBeNull();
    expect(binOf(Number.NaN, bins)).toBeNull();
  });

  it('refuses thresholds that are not ascending, not finite or too many', () => {
    expect(() => defineBins([])).toThrow(RangeError);
    expect(() => defineBins([1, 2, 3, 4, 5])).toThrow(RangeError);
    expect(() => defineBins([2, 2])).toThrow(RangeError);
    expect(() => defineBins([3, 1])).toThrow(RangeError);
    expect(() => defineBins([Number.POSITIVE_INFINITY])).toThrow(RangeError);
  });

  it('lists the bins with open ends for a legend', () => {
    expect(binRanges(defineBins([5, 10]))).toEqual([
      { bin: 1, from: null, to: 5 },
      { bin: 2, from: 5, to: 10 },
      { bin: 3, from: 10, to: null },
    ]);
  });

  it('spreads fewer bins over the whole sequential palette', () => {
    expect([1, 2, 3, 4, 5].map(bin => binToken(bin))).toEqual(['var(--chart-seq-1)', 'var(--chart-seq-2)', 'var(--chart-seq-3)', 'var(--chart-seq-4)', 'var(--chart-seq-5)']);
    expect([1, 2, 3].map(bin => binToken(bin, 3))).toEqual(['var(--chart-seq-1)', 'var(--chart-seq-3)', 'var(--chart-seq-5)']);
    expect(binToken(9, 3)).toBe('var(--chart-seq-5)');
  });
});

describe('range geometry', () => {
  it('places the midpoint, the steps and the value in percent', () => {
    expect(rangeGeometry({ min: 4000, mid: 5000, max: 6000, steps: [4500, 5000, 5500], value: 4750 })).toEqual({
      mid: 50,
      steps: [25, 50, 75],
      value: 37.5,
      position: 'within',
    });
  });

  it('drops steps outside the range and sorts the rest', () => {
    expect(rangeGeometry({ min: 0, mid: 3, max: 9, steps: [9, -1, 3, 3, 12], value: null }).steps).toEqual([33.33, 100]);
  });

  it('clamps a value outside the range to the end it passed and says which', () => {
    expect(rangeGeometry({ min: 10, mid: 15, max: 20, value: 8 })).toMatchObject({ value: 0, position: 'below' });
    expect(rangeGeometry({ min: 10, mid: 15, max: 20, value: 25 })).toMatchObject({ value: 100, position: 'above' });
    expect(rangeGeometry({ min: 10, mid: 15, max: 20, value: 20 })).toMatchObject({ value: 100, position: 'within' });
  });

  it('has no dot without a value, and centres a range of one point', () => {
    expect(rangeGeometry({ min: 1, mid: 2, max: 3, value: null })).toMatchObject({ value: null, position: null });
    expect(rangeGeometry({ min: 5, mid: 5, max: 5, value: 5 })).toEqual({ mid: 50, steps: [], value: 50, position: 'within' });
  });

  it('refuses a range out of order', () => {
    expect(() => rangeGeometry({ min: 10, mid: 5, max: 20, value: 7 })).toThrow(RangeError);
    expect(() => rangeGeometry({ min: 1, mid: 2, max: Number.NaN, value: 1 })).toThrow(RangeError);
  });
});

describe('diff rows', () => {
  const groups = [
    { key: 'assignment', label: 'Assignment', rows: [{ label: 'Job', before: 'Analyst', after: 'Coordinator' }, { label: 'Unit', before: 'Finance', after: 'Finance' }] },
    { key: 'schedule', label: 'Schedule', rows: [{ label: 'Hours', before: '44', after: '44' }] },
    { key: 'pay', label: 'Pay', rows: [{ label: 'Base pay', before: '5000', after: '5000', changed: true }] },
  ];

  it('counts the changed rows of each group and collapses unchanged groups', () => {
    const views = diffGroups(groups);
    expect(views.map(group => [group.key, group.changedCount, group.collapsed])).toEqual([['assignment', 1, false], ['schedule', 0, true], ['pay', 1, false]]);
    expect(changedTotal(views)).toBe(2);
  });

  it('keeps every group open when asked', () => {
    expect(diffGroups(groups, { collapsedUnchanged: false }).every(group => !group.collapsed)).toBe(true);
  });

  it('reads blank text as nothing, and a row that says it changed as changed', () => {
    expect(rowChanged({ label: 'Planned end', before: '', after: null })).toBe(false);
    expect(rowChanged({ label: 'Planned end', before: null, after: '2027-01-31' })).toBe(true);
    expect(rowChanged({ label: 'Hours', before: '44', after: '44', changed: true })).toBe(true);
    expect(diffGroups([{ key: 'k', label: 'K', rows: [{ label: 'x', before: ' ', after: 'y' }] }])[0]!.rows[0]!.before).toBeNull();
  });
});

describe('segmented bar', () => {
  it('sizes segments by count and widens a small one so it can be clicked', () => {
    const layout = segmentLayout([{ key: 'open', count: 97 }, { key: 'blocked', count: 1 }, { key: 'overdue', count: 0 }, { key: 'closed', count: 2 }]);
    expect(layout.map(item => item.width)).toEqual([94, 3, 0, 3]);
    expect(layout.map(item => item.share)).toEqual([97, 1, 0, 2]);
    expect(layout.reduce((sum, item) => sum + item.width, 0)).toBeCloseTo(100, 5);
  });

  it('draws nothing when every count is zero', () => {
    expect(segmentLayout([{ key: 'a', count: 0 }, { key: 'b', count: 0 }]).every(item => item.width === 0)).toBe(true);
  });

  it('moves along a legend with the arrows, Home and End, wrapping at the ends', () => {
    const keys = ['open', 'blocked', 'overdue'];
    expect(nextKey(keys, 'open', 'ArrowRight')).toBe('blocked');
    expect(nextKey(keys, 'overdue', 'ArrowRight')).toBe('open');
    expect(nextKey(keys, 'open', 'ArrowLeft')).toBe('overdue');
    expect(nextKey(keys, null, 'ArrowDown')).toBe('open');
    expect(nextKey(keys, 'blocked', 'End')).toBe('overdue');
    expect(nextKey(keys, 'blocked', 'Home')).toBe('open');
    expect(nextKey(keys, 'blocked', 'Enter')).toBeNull();
  });

  it('moves in a grid with the arrows and stops at the edges', () => {
    expect(gridNeighbour({ row: 0, column: 0 }, 'ArrowLeft', 3, 4)).toEqual({ row: 0, column: 0 });
    expect(gridNeighbour({ row: 0, column: 0 }, 'ArrowRight', 3, 4)).toEqual({ row: 0, column: 1 });
    expect(gridNeighbour({ row: 2, column: 1 }, 'ArrowDown', 3, 4)).toEqual({ row: 2, column: 1 });
    expect(gridNeighbour({ row: 1, column: 1 }, 'End', 3, 4)).toEqual({ row: 1, column: 3 });
    expect(gridNeighbour({ row: 1, column: 1 }, 'Tab', 3, 4)).toBeNull();
  });
});
