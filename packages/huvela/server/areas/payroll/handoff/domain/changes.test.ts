/**
 * A Hand-off Package's identity and its changes section: pure.
 */
import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../kernel/ids';
import { type ComparedLine, changesBetween, packageIdentity } from './changes';

const line = (relationshipId: string, elementId: string, rest: Partial<ComparedLine> = {}): ComparedLine => ({
  relationshipId: relationshipId as Id,
  elementId: elementId as Id,
  quantity: '30',
  segmentFrom: '2026-11-01',
  segmentTo: '2026-11-30',
  valueAmount: null,
  referenceAmount: '3500.0000',
  ...rest,
});

describe('the package identity', () => {
  const identity = { schemaVersion: 1, runId: 'run' as Id, revision: 1, setHash: 'set', supersedes: null };

  it('is the same for the same approval, and different for another revision, set or predecessor', () => {
    expect(packageIdentity(identity)).toBe(packageIdentity({ ...identity }));
    expect(packageIdentity({ ...identity, revision: 2 })).not.toBe(packageIdentity(identity));
    expect(packageIdentity({ ...identity, setHash: 'other' })).not.toBe(packageIdentity(identity));
    expect(packageIdentity({ ...identity, supersedes: packageIdentity(identity) })).not.toBe(packageIdentity(identity));
  });
});

describe('the changes since the last dispatched package', () => {
  it('is empty for a first package', () => {
    expect(changesBetween(null, [line('ana', 'base')])).toEqual([]);
  });

  it('names who joined, who left and whose lines changed, by element', () => {
    const before = [line('ana', 'base'), line('bia', 'base'), line('caio', 'base')];
    const after = [line('ana', 'base'), line('bia', 'base', { quantity: '20', segmentTo: '2026-11-20' }), line('bia', 'bonus', { valueAmount: '100.0000' }), line('davi', 'base')];
    expect(changesBetween(before, after)).toEqual([
      { relationshipId: 'bia', kind: 'lines_changed', elements: ['base', 'bonus'] },
      { relationshipId: 'caio', kind: 'left', elements: [] },
      { relationshipId: 'davi', kind: 'joined', elements: [] },
    ]);
  });

  it('ignores the order of lines', () => {
    expect(changesBetween([line('ana', 'base'), line('ana', 'bonus')], [line('ana', 'bonus'), line('ana', 'base')])).toEqual([]);
  });
});
