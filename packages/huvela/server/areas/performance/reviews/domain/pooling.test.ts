import { describe, expect, it } from 'vitest';
import { poolRelations } from './pooling';
import { computeResult, recompute } from './score';

describe('anonymous input in a review result', () => {
  it('collapses a thin Relation, excludes a thin total, and ignores empty Relations', () => {
    expect(poolRelations({ peer: 3, report: 2, other: 0 }, 3)).toBe('pooled');
    expect(poolRelations({ peer: 1, report: 1 }, 3)).toBe('none');
    expect(poolRelations({ peer: 3, report: 3, other: 0 }, 3)).toBe('relations');
  });

  it('uses the exact pooled mean and only the weights represented by the disclosed pool', () => {
    const scored = computeResult({
      sections: [{ id: 'work', weight: 1, computable: true, minCoverage: 50,
        items: [{ id: 'quality', weight: 1, min: 1, max: 5 }],
        relations: [{ relation: 'manager', weight: 2 }, { relation: 'peer', weight: 1 }, { relation: 'report', weight: 3 }, { relation: 'other', weight: 5 }],
      }],
      answers: { manager: { quality: 5 } },
      anonymous: { cut: 'pooled', groups: [{ relations: ['peer', 'report'], responses: 3, items: [{ item: 'quality', type: 'scale', suppressed: false, sum: 4, count: 3 }] }] },
    });
    expect(scored.value).toBe('38.89');
    expect(scored.explanation.relationWeights).toContainEqual({ section: 'work', relation: 'pooled', weight: 4 });
    expect(recompute(scored.explanation)).toBe('38.89');
  });
});
