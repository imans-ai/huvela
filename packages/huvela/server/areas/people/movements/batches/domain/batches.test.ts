import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../../kernel/ids';
import { type GrantScope, accessDiff, proposalFor, reaches } from './access-diff';
import {
  canChangeMembership, freezeMembership, isBatchMovementType, membershipChange, mergeCommon, revisionOf, splitMembers, stateAfterApproval, stateAfterResolution,
} from './batches';

const id = (name: string) => name as Id;
const [a, b, c, d] = [id('a'), id('b'), id('c'), id('d')];

describe('frozen membership', () => {
  it('keeps every candidate once, in the order found, and reports the ones outside the population', () => {
    expect(freezeMembership([a, b, a, c], new Set([a, c]))).toEqual({ members: [a, c], outside: [b] });
  });

  it('is decided by the candidates at drafting: a later match is a new candidate list, never a change of the batch', () => {
    const drafted = freezeMembership([a, b], new Set([a, b, c]));
    expect(drafted.members).toEqual([a, b]);
    expect(drafted.members).not.toContain(c);
  });
});

describe('removal versus addition after submission', () => {
  it('keeps the decisions when rows are removed from a batch being decided', () => {
    expect(membershipChange([a, b, c], [a, c], 'pending')).toEqual({ added: [], removed: [b], kind: 'removal', needsApproval: false });
  });

  it('asks for a new approval when rows are added, with or without removals', () => {
    expect(membershipChange([a, b], [a, b, c], 'pending')).toMatchObject({ added: [c], kind: 'addition', needsApproval: true });
    expect(membershipChange([a, b], [a, c], 'pending')).toMatchObject({ added: [c], removed: [b], kind: 'mixed', needsApproval: true });
  });

  it('needs no approval for any change of a draft, and sees no change when the members are the same', () => {
    expect(membershipChange([a], [a, b], 'draft').needsApproval).toBe(false);
    expect(membershipChange([a, b], [b, a], 'pending').kind).toBe('none');
  });

  it('lets only a draft or a batch being decided change members', () => {
    expect(canChangeMembership('draft')).toBe(true);
    expect(canChangeMembership('pending')).toBe(true);
    for (const state of ['applied', 'rejected', 'withdrawn', 'split'] as const) expect(canChangeMembership(state)).toBe(false);
  });
});

describe('staleness at approval', () => {
  it('applies when every row still holds, and returns the batch to draft naming the stale rows otherwise', () => {
    expect(stateAfterApproval([{ relationshipId: a, stale: false }, { relationshipId: b, stale: false }])).toEqual({ state: 'applied', stale: [] });
    expect(stateAfterApproval([{ relationshipId: a, stale: false }, { relationshipId: b, stale: true }])).toEqual({ state: 'draft', stale: [b] });
  });

  it('maps the other outcomes of the case', () => {
    expect(stateAfterResolution('rejected')).toBe('rejected');
    expect(stateAfterResolution('returned')).toBe('draft');
    expect(stateAfterResolution('expired')).toBe('withdrawn');
    expect(stateAfterResolution('cancelled')).toBe('withdrawn');
  });
});

describe('building rows and revisions', () => {
  it('lays the common values over each value in force, so a Movement carries the whole group', () => {
    const before = { assignment: { unitId: 'u1', jobId: 'j1' }, work_setting: { arrangement: 'on_site', locationId: 'l1' } };
    expect(mergeCommon(before, { assignment: { unitId: 'u2', jobId: null } })).toEqual({ assignment: { unitId: 'u2', jobId: 'j1' } });
    expect(mergeCommon({}, { work_setting: { arrangement: 'hybrid' } })).toEqual({ work_setting: { arrangement: 'hybrid' } });
  });

  it('names a revision by the version and the sorted members', () => {
    expect(revisionOf(3, [c, a])).toBe('3:a,c');
  });

  it('splits along the groups named, keeping the batch order and a group for members no group named', () => {
    expect(splitMembers([a, b, c, d], [[c, a], [b]])).toEqual([[a, c], [b], [d]]);
  });

  it('offers only the types that change confirmed relationships', () => {
    expect(isBatchMovementType('transfer')).toBe(true);
    expect(isBatchMovementType('hire')).toBe(false);
    expect(isBatchMovementType('termination')).toBe(false);
  });
});

describe('the access diff', () => {
  const parents = new Map<Id, Id | null>([[id('root'), null], [id('sales'), id('root')], [id('marketing'), id('root')]]);
  const after = new Map<Id, Id | null>([[id('root'), null], [id('sales'), id('root')]]);
  const grant = (unitIds: readonly Id[] | null): GrantScope => ({ id: id(`g-${unitIds?.join('-') ?? 'all'}`), userName: 'Ana', profileLabelKey: null, profileName: 'Gestão', legalEntityIds: null, unitIds });
  const le = id('le');

  it('reaches a relationship in one of the Grant\'s units or below it', () => {
    expect(reaches(grant([id('root')]), { unitId: id('sales'), legalEntityId: le }, parents)).toBe(true);
    expect(reaches(grant([id('marketing')]), { unitId: id('sales'), legalEntityId: le }, parents)).toBe(false);
    expect(reaches({ ...grant(null), legalEntityIds: [id('other')] }, { unitId: id('sales'), legalEntityId: le }, parents)).toBe(false);
  });

  it('names who gains and loses people, and the Grants on closing units with a proposal to re-point them', () => {
    const diff = accessDiff({
      grants: [grant([id('marketing')]), grant([id('sales')]), grant(null)],
      before: { parents, placement: new Map([[a, { unitId: id('marketing'), legalEntityId: le }], [b, { unitId: id('marketing'), legalEntityId: le }]]) },
      after: { parents: after, placement: new Map([[a, { unitId: id('sales'), legalEntityId: le }], [b, { unitId: id('sales'), legalEntityId: le }]]) },
      closingUnitIds: [id('marketing')],
    });
    expect(diff.changes).toEqual([
      expect.objectContaining({ grantId: 'g-marketing', gained: [], lost: [a, b] }),
      expect.objectContaining({ grantId: 'g-sales', gained: [a, b], lost: [] }),
    ]);
    expect(diff.closingUnitGrants).toEqual([expect.objectContaining({ grantId: 'g-marketing', closingUnitIds: ['marketing'], proposedUnitId: 'sales' })]);
  });

  it('proposes the closing unit\'s parent when nobody leaves it', () => {
    const side = { parents, placement: new Map() };
    expect(proposalFor(id('marketing'), side, side)).toBe('root');
  });
});
