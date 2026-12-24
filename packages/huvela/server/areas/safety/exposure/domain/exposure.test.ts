import { describe, expect, it } from 'vitest';
import { planRevision, proposeGroups } from './exposure';

describe('exposure proposals', () => {
  it('matches every specified dimension, keeps secondary duties and pins the winning rule per group', () => {
    expect(proposeGroups({ establishmentId: 'plant', jobId: 'operator', functionId: null }, [
      { id: 'broad', version: 1, groupId: 'production', priority: 0, criteria: { establishmentId: 'plant' } },
      { id: 'specific', version: 3, groupId: 'production', priority: 5, criteria: { establishmentId: 'plant', jobId: 'operator' } },
      { id: 'secondary', version: 1, groupId: 'warehouse', priority: 2, criteria: { jobId: 'operator' } },
      { id: 'wrong', version: 1, groupId: 'laboratory', priority: 9, criteria: { functionId: 'chemist' } },
    ])).toEqual([
      { groupId: 'production', ruleId: 'specific', ruleVersion: 3 },
      { groupId: 'warehouse', ruleId: 'secondary', ruleVersion: 1 },
    ]);
  });

  it('fans out only the matching version and keeps exclusions and hazard differences explicit', () => {
    expect(planRevision('old', [
      { relationshipId: 'one', groupVersionId: 'old' },
      { relationshipId: 'two', groupVersionId: 'old' },
      { relationshipId: 'three', groupVersionId: 'other' },
    ], ['two'], ['physical:noise'], ['physical:noise', 'chemical:dust'])).toEqual({
      affected: ['one'], excluded: ['two'], added: ['chemical:dust'], removed: [],
    });
  });
});
