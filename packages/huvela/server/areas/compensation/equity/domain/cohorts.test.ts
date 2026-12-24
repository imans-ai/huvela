import { describe, expect, it } from 'vitest';
import { resolveCohorts } from './cohorts';

describe('equity Cohorts', () => {
  const row = { grade: 'G1', familyLevel: 'Operations:1', job: 'Operator', occupation: 'Plant' };

  it('prefers grade at exactly eighty percent coverage and leaves gaps explicit', () => {
    expect(resolveCohorts([row, row, row, row, { ...row, grade: null }])).toEqual({
      axis: 'grade', keys: ['G1', 'G1', 'G1', 'G1', 'unmapped'],
    });
  });

  it('uses one fallback axis for the whole population', () => {
    expect(resolveCohorts([row, { ...row, grade: null }])).toEqual({
      axis: 'familyLevel', keys: ['Operations:1', 'Operations:1'],
    });
  });
});
