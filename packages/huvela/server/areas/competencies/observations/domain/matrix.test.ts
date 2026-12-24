import { describe, expect, it } from 'vitest';
import { type CellFacts, cellState, columnCoverage, comparisonState } from './matrix';

const facts = (partial: Partial<CellFacts>): CellFacts => ({ expectedLevel: null, assessedLevel: null, gap: null, incomparable: false, hidden: false, ...partial });

describe('cellState', () => {
  it('reads met, below, not expected, incomparable, not assessed and hidden', () => {
    expect(cellState(facts({ expectedLevel: 3, assessedLevel: 3, gap: 0 }))).toBe('met');
    expect(cellState(facts({ expectedLevel: 3, assessedLevel: 4, gap: 1 }))).toBe('met');
    expect(cellState(facts({ expectedLevel: 3, assessedLevel: 2, gap: -1 }))).toBe('below');
    expect(cellState(facts({ assessedLevel: 2 }))).toBe('not_expected');
    expect(cellState(facts({ expectedLevel: 3, assessedLevel: 5, incomparable: true }))).toBe('incomparable');
    expect(cellState(facts({ expectedLevel: 3 }))).toBe('not_assessed');
    expect(cellState(facts({ expectedLevel: 3, hidden: true }))).toBe('hidden');
  });
});

describe('columnCoverage', () => {
  it('counts per column only, by level and against the most common expected level', () => {
    const cells = [
      facts({ expectedLevel: 2, assessedLevel: 3, gap: 1 }),
      facts({ expectedLevel: 2, assessedLevel: 1, gap: -1 }),
      facts({ expectedLevel: 3, assessedLevel: 2, gap: -1 }),
      facts({ expectedLevel: 3 }),
      facts({ expectedLevel: 2, assessedLevel: 5, incomparable: true }),
      facts({ assessedLevel: 4 }),
    ].map(cell => ({ ...cell, state: cellState(cell) }));
    expect(columnCoverage(cells, 5)).toEqual({ assessed: 4, expected: 5, met: 1, atOrAbove: [4, 3, 2, 1, 0], threshold: 2 });
  });

  it('names no threshold when nobody is expected, and the lower level on a tie', () => {
    expect(columnCoverage([], 3)).toEqual({ assessed: 0, expected: 0, met: 0, atOrAbove: [0, 0, 0], threshold: null });
    const tie = [facts({ expectedLevel: 4 }), facts({ expectedLevel: 2 })].map(cell => ({ ...cell, state: cellState(cell) }));
    expect(columnCoverage(tie, 5).threshold).toBe(2);
  });
});

describe('comparisonState', () => {
  it('is met only with an assessment on a comparable scale at or above the expected level', () => {
    expect(comparisonState({ expectedLevel: 3, assessedLevel: 3, comparable: true })).toBe('met');
    expect(comparisonState({ expectedLevel: 3, assessedLevel: 2, comparable: true })).toBe('not_met');
    expect(comparisonState({ expectedLevel: 3, assessedLevel: 5, comparable: false })).toBe('not_assessed');
    expect(comparisonState({ expectedLevel: 3, assessedLevel: null, comparable: true })).toBe('not_assessed');
  });
});
