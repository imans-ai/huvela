/**
 * Golden cases of the survey Release (ADR 0130) through the `disclosure` kernel's joint rule: what
 * a closed survey shows for a fixed buffer and plan. The figures are worked by hand in the
 * comments, so a change to the rule or the rounding shows here.
 */
import { describe, expect, it } from 'vitest';
import { JOINT_RULE_VERSION, cellKey } from '../../disclosure';
import { type AnswerRow, parseDefinition } from './definition';
import { parseReleasePlan, type ReleasePlanInput } from './plan';
import { RELEASE_ALGORITHM, type ReleasedCell, type SealedRow, computeRelease, expiredRelease, rangeOf, steppedShares } from './release';

const text = (en: string) => ({ 'pt-br': en, en, 'es': en });

const definition = parseDefinition({
  key: 'climate.pulse',
  title: text('Pulse'),
  items: [
    { id: 'workload', type: 'scale', text: text('My workload is manageable'), scale: { min: 1, max: 5 } },
    { id: 'comment', type: 'text', text: text('Anything else?'), required: false },
    { id: 'idea', type: 'text', text: text('One idea'), required: false },
  ],
});

const FAVOURABILITY = { 1: 'unfavourable', 2: 'unfavourable', 3: 'neutral', 4: 'favourable', 5: 'favourable' } as const;

const planOf = (dimensions: string[], input: ReleasePlanInput = {}) => parseReleasePlan(definition, dimensions, {
  bands: { workload: FAVOURABILITY },
  composites: [{ key: 'wellbeing', items: ['workload'], band: 'favourable' }],
  ...input,
});

let next = 0;
function rowsOf(unit: string | null, values: readonly number[], comments: Readonly<Record<number, { item: string; text: string }>> = {}): SealedRow[] {
  return values.map((value, index) => {
    next += 1;
    const answers: AnswerRow[] = [{ item: 'workload', number: value, option: null, text: null }];
    const comment = comments[index];
    if (comment) answers.push({ item: comment.item, number: null, option: null, text: comment.text });
    return { id: `row-${String(next).padStart(3, '0')}`, group: unit === null ? {} : { unit }, answers };
  });
}

const cellOf = (cells: readonly ReleasedCell[], fixed: Record<string, string | null>) => cells.find(cell => cell.key === cellKey(fixed))!;

describe('the survey Release', () => {
  it('releases the total with bands, shares, a mean and a range of answers, and the comments above the comment minimum', () => {
    // workload: 1×1, 2×1, 3×3, 4×4, 5×3 → favourable 7/12 = 58.3 → 58, neutral 3/12 = 25,
    // unfavourable 2/12 = 16.7 → 17; mean 43/12 = 3.58.
    const rows = rowsOf(null, [5, 5, 4, 4, 4, 3, 3, 2, 1, 5, 4, 3], {
      0: { item: 'comment', text: 'More breaks' },
      1: { item: 'comment', text: 'Better tools' },
      2: { item: 'comment', text: 'Earlier bus' },
      3: { item: 'idea', text: 'A garden' },
      4: { item: 'idea', text: 'A library' },
    });
    const { document, texts } = computeRelease({ definition, plan: planOf([], { commentMinimum: 3 }), minimum: 5, admitted: 15, rows });

    expect(document).toMatchObject({ algorithm: RELEASE_ALGORITHM, disclosure: JOINT_RULE_VERSION, outcome: 'released', insufficient: null, views: { total: 'released' } });
    const total = cellOf(document.cells, {});
    expect(total).toMatchObject({ views: ['total'], decision: 'shown', minimum: 5, admitted: 15, answered: { exact: 12 } });
    expect(total.items.workload).toEqual({
      decision: 'shown',
      answered: { from: 10, below: 20 },
      bands: [{ value: 'unfavourable', percent: 17 }, { value: 'neutral', percent: 25 }, { value: 'favourable', percent: 58 }],
      distribution: [{ value: '1', percent: 8 }, { value: '2', percent: 8 }, { value: '3', percent: 25 }, { value: '4', percent: 33 }, { value: '5', percent: 25 }],
      mean: 3.58,
      enps: null,
    });
    expect(total.composites).toEqual({ wellbeing: 58 });
    expect(document.texts).toEqual([{ item: 'comment', available: true }, { item: 'idea', available: false }]);
    expect(texts.map(entry => entry.text).sort()).toEqual(['Better tools', 'Earlier bus', 'More breaks']);
  });

  it('hides a small unit and its complement, shows the larger units as bands below the detail minimum, and keeps the total exact', () => {
    // Units A 8, B 7, C 6, D 2 (minimum 5, detail 10). D is below the minimum; C, the smallest
    // shown sibling, is hidden so that D cannot be had as the total minus the others. Two of four
    // units hidden is not more than half, so the view is released.
    const rows = [
      ...rowsOf('A', [5, 5, 4, 4, 4, 3, 2, 1]),
      ...rowsOf('B', [4, 4, 4, 3, 3, 2, 5]),
      ...rowsOf('C', [1, 2, 3, 4, 5, 1]),
      ...rowsOf('D', [5, 1]),
    ];
    const plan = planOf(['unit'], { views: [{ key: 'by_unit', groupBy: ['unit'] }] });
    const { document } = computeRelease({ definition, plan, minimum: 5, admitted: 30, rows });

    expect(document.views).toEqual({ total: 'released', by_unit: 'released' });
    // Total: 1×4, 2×3, 3×4, 4×7, 5×5 of 23 → favourable 12/23 = 52, neutral 4/23 = 17,
    // unfavourable 7/23 = 30; mean 75/23 = 3.26.
    expect(cellOf(document.cells, {})).toMatchObject({
      decision: 'shown',
      answered: { exact: 23 },
      items: { workload: { decision: 'shown', answered: { from: 20, below: 50 }, mean: 3.26 } },
      composites: { wellbeing: 52 },
    });
    // A: favourable 5, neutral 1, unfavourable 2 of 8 in twenty 5-point steps: 12.5, 2.5, 5 →
    // 12, 2, 5 and one step left to the larger remainder, the earlier on a tie (neutral).
    expect(cellOf(document.cells, { unit: 'A' })).toMatchObject({
      views: ['by_unit'],
      decision: 'shown',
      admitted: null,
      answered: { from: 5, below: 10 },
      items: { workload: { decision: 'band_only', answered: { from: 0, below: 10 }, bands: [{ value: 'unfavourable', percent: 25 }, { value: 'neutral', percent: 15 }, { value: 'favourable', percent: 60 }] } },
      composites: { wellbeing: null },
    });
    // B: 4, 2, 1 of 7 → 11.43, 5.71, 2.86 → 11, 5, 2 and two steps to unfavourable and neutral.
    expect(cellOf(document.cells, { unit: 'B' }).items.workload).toMatchObject({
      decision: 'band_only',
      bands: [{ value: 'unfavourable', percent: 15 }, { value: 'neutral', percent: 30 }, { value: 'favourable', percent: 55 }],
    });
    for (const unit of ['C', 'D']) {
      expect(cellOf(document.cells, { unit })).toEqual({
        key: cellKey({ unit }), views: ['by_unit'], group: { unit }, decision: 'hidden', minimum: 5, admitted: null, answered: null, items: {}, composites: {},
      });
    }
  });

  it('withdraws a view that would hide more than half of its groups, and still releases the total', () => {
    // Units A 6, B 6, C 2: C hidden, then A as its complement; two of three hidden.
    const rows = [...rowsOf('A', [4, 4, 4, 3, 2, 5]), ...rowsOf('B', [1, 2, 3, 4, 5, 5]), ...rowsOf('C', [4, 2])];
    const { document } = computeRelease({ definition, plan: planOf(['unit'], { views: [{ key: 'by_unit', groupBy: ['unit'] }] }), minimum: 5, admitted: 14, rows });
    expect(document.outcome).toBe('released');
    expect(document.views).toEqual({ total: 'released', by_unit: 'insufficient' });
    expect(document.cells.filter(cell => cell.views.includes('by_unit')).map(cell => cell.decision)).toEqual(['hidden', 'hidden', 'hidden']);
    expect(cellOf(document.cells, {}).decision).toBe('shown');
  });

  it('counts admitted people from the expected groups, lists an expected group nobody answered, and drops a forecast the answers exceeded', () => {
    const rows = [...rowsOf('A', [4, 4, 4, 3, 2, 5]), ...rowsOf('B', [1, 2, 3, 4, 5, 5])];
    const plan = planOf(['unit'], {
      views: [{ key: 'by_unit', groupBy: ['unit'] }],
      expectedGroups: [{ group: { unit: 'A' }, admitted: 25 }, { group: { unit: 'B' }, admitted: 4 }, { group: { unit: 'E' }, admitted: 0 }],
    });
    const { document } = computeRelease({ definition, plan, minimum: 5, admitted: 29, rows });
    expect(cellOf(document.cells, { unit: 'E' })).toMatchObject({ decision: 'hidden', admitted: 0 });
    expect(cellOf(document.cells, { unit: 'A' })).toMatchObject({ decision: 'shown', admitted: 25, answered: { exact: 6 } });
    // Six answered where four were expected: the forecast is not shown.
    expect(cellOf(document.cells, { unit: 'B' })).toMatchObject({ decision: 'shown', admitted: null, answered: { from: 5, below: 10 } });
  });

  it('releases nothing below the minimum: no cell, no figure, no comment', () => {
    const rows = rowsOf('A', [5, 4, 4, 1], { 0: { item: 'comment', text: 'Only four of us' } });
    const { document, texts } = computeRelease({ definition, plan: planOf(['unit'], { views: [{ key: 'by_unit', groupBy: ['unit'] }], commentMinimum: 3 }), minimum: 5, admitted: 9, rows });
    expect(document).toMatchObject({ outcome: 'insufficient', insufficient: 'below_minimum', views: { total: 'insufficient', by_unit: 'insufficient' }, cells: [] });
    expect(document.texts.every(entry => !entry.available)).toBe(true);
    expect(texts).toEqual([]);
  });

  it('marks a survey disposed after 24 months open as expired, with nothing released', () => {
    expect(expiredRelease(definition, planOf(['unit'], { views: [{ key: 'by_unit', groupBy: ['unit'] }] }))).toMatchObject({
      outcome: 'insufficient', insufficient: 'expired', views: { total: 'insufficient', by_unit: 'insufficient' }, cells: [],
    });
  });

  it('publishes counts in ranges from the floor, and band shares in 5-point steps that sum to 100', () => {
    expect([rangeOf(4, 5), rangeOf(5, 5), rangeOf(12, 10), rangeOf(73, 10), rangeOf(250_000, 10)]).toEqual([
      { from: 0, below: 5 }, { from: 5, below: 10 }, { from: 10, below: 20 }, { from: 50, below: 100 }, { from: 100_000, below: null },
    ]);
    const shares = steppedShares([['a', 1], ['b', 1], ['c', 1]], 5);
    expect(shares).toEqual([{ value: 'a', percent: 35 }, { value: 'b', percent: 35 }, { value: 'c', percent: 30 }]);
    expect(steppedShares([['a', 0], ['b', 0]], 5)).toEqual([{ value: 'a', percent: 0 }, { value: 'b', percent: 0 }]);
  });
});

describe('the Release Plan', () => {
  const refused = (dimensions: Parameters<typeof parseReleasePlan>[1], input: ReleasePlanInput) => {
    try {
      parseReleasePlan(definition, dimensions, input);
      return [];
    }
    catch (error) {
      return ((error as { details?: { issues?: { path: unknown[] }[] } }).details?.issues ?? []).map(issue => issue.path.join('.'));
    }
  };

  it('accepts the total, single dimensions and a nested pair', () => {
    const plan = parseReleasePlan(definition, ['unit_top', { code: 'reporting_group', nestedIn: 'unit_top', minimum: 7 }], {
      views: [{ key: 'by_top', groupBy: ['unit_top'] }, { key: 'by_group', groupBy: ['unit_top', 'reporting_group'] }],
    });
    expect(plan).toMatchObject({ detailMinimum: 10, commentMinimum: 10, dimensions: [{ code: 'unit_top' }, { code: 'reporting_group', nestedIn: 'unit_top', minimum: 7 }] });
  });

  it('refuses a free pair, a ninth view, a view named total, a band map that misses an answer and a composite without its band', () => {
    expect(refused(['unit', 'shift'], { views: [{ key: 'pair', groupBy: ['unit', 'shift'] }] })).toEqual(['release.views.0.groupBy']);
    const nine = Array.from({ length: 9 }, (_, i) => ({ key: `v${i}`, groupBy: ['unit'] }));
    expect(refused(['unit'], { views: nine })).toContain('release.views');
    expect(refused(['unit'], { views: [{ key: 'total', groupBy: ['unit'] }] })).toEqual(['release.views.0.key']);
    expect(refused([], { bands: { workload: { 1: 'low', 2: 'low', 3: 'mid', 4: 'high' } } })).toEqual(['release.bands.workload.5']);
    expect(refused([], { bands: { comment: { a: 'b' } } })).toEqual(['release.bands.comment']);
    expect(refused([], { composites: [{ key: 'theme', items: ['workload'], band: 'favourable' }] })).toEqual(['release.composites.0.items.0']);
    expect(refused(['unit'], { detailMinimum: 2, expectedGroups: [{ group: { shift: 'night' }, admitted: 3 }] }))
      .toEqual(['release.detailMinimum', 'release.expectedGroups.0.group.shift']);
  });
});
