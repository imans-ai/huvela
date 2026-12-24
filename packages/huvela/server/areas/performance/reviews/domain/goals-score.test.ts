import { describe, expect, it } from 'vitest';
import { computeResult, recompute } from './score';

describe('goal attainment in a review', () => {
  it('caps attainment, weighs unweighted measured goals equally, and omits context and unmeasured goals', () => {
    const result = computeResult({ sections: [], answers: {}, goalSections: [{ id: 'goals', weight: 100, cap: 1 }], goals: {
      goals: [
        { ref: 'a', title: 'Measured', attainment: 0.5, weight: null, final: true },
        { ref: 'b', title: 'Above target', attainment: 1.2, weight: null, final: false },
        { ref: 'c', title: 'Unmeasured', attainment: null, weight: null, final: false },
      ], context: [{ ref: 'unit', title: 'Shared context' }],
    } });
    expect(result.value).toBe('75.00');
    expect(recompute(result.explanation)).toBe('75.00');
    expect(result.explanation.inputs.map(({ item }) => item)).toEqual(['a', 'b']);
    expect(result.explanation.exclusions).toContainEqual({ section: 'goals', relation: null, item: 'c', reason: 'unmeasured' });
  });
});
