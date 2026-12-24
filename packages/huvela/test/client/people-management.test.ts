/**
 * The pure helpers of the `management` client group: the proposal the appointment form's fields
 * describe for each action, the "My team" badge slot, and the counts of an appointment's access diff.
 */
import { describe, expect, it } from 'vitest';
import { accessDiffView, holderGroups } from '../../app/areas/people/management/access-diff';
import { appointmentFormState, appointmentPayload } from '../../app/areas/people/management/forms';
import { registerTeamBadge, teamBadges } from '../../app/areas/people/management/badges';
import { type ManagerSource, sourceKey } from '../../app/areas/people/management/types';

describe('the appointment form', () => {
  const state = (changes: Partial<ReturnType<typeof appointmentFormState>>) => ({ ...appointmentFormState('2026-11-14'), ...changes });

  it('describes a head from a date, open-ended unless a last day is typed', () => {
    expect(appointmentPayload({ action: 'head', unitId: 'u1', appointmentId: null, state: state({}) })).toBeNull();
    expect(appointmentPayload({ action: 'head', unitId: 'u1', appointmentId: null, state: state({ relationshipId: 'r1' }) }))
      .toEqual({ action: 'head', unitId: 'u1', relationshipId: 'r1', from: '2026-11-14', until: null });
  });

  it('needs a last day for an Acting Manager', () => {
    expect(appointmentPayload({ action: 'acting', unitId: 'u1', appointmentId: null, state: state({ relationshipId: 'r1' }) })).toBeNull();
    expect(appointmentPayload({ action: 'acting', unitId: 'u1', appointmentId: null, state: state({ relationshipId: 'r1', until: '2026-12-31' }) }))
      .toEqual({ action: 'acting', unitId: 'u1', coveredRelationshipId: null, relationshipId: 'r1', from: '2026-11-14', until: '2026-12-31' });
  });

  it('ends an appointment on its last day, with a trimmed reason', () => {
    expect(appointmentPayload({ action: 'end', unitId: 'u1', appointmentId: null, state: state({}) })).toBeNull();
    expect(appointmentPayload({ action: 'end', unitId: 'u1', appointmentId: 'a1', state: state({ reason: '  Mudou de área ' }) }))
      .toEqual({ action: 'end', appointmentId: 'a1', lastDay: '2026-11-14', reason: 'Mudou de área' });
    expect(appointmentPayload({ action: 'end', unitId: 'u1', appointmentId: 'a1', state: state({ reason: ' ' }) })).toMatchObject({ reason: null });
  });
});

describe('the My team badge slot', () => {
  it('orders badges and replaces one registered again', () => {
    const first = { name: 'First' };
    const second = { name: 'Second' };
    registerTeamBadge({ id: 'test.second', order: 20, component: second });
    registerTeamBadge({ id: 'test.first', order: 10, component: { name: 'Old' } });
    registerTeamBadge({ id: 'test.first', order: 10, component: first });
    expect(teamBadges().filter(badge => badge.id.startsWith('test.')).map(badge => badge.component)).toEqual([first, second]);
  });

  it('names how a manager was found with a copy key', () => {
    expect(sourceKey('inherited')).toBe('huvela.people.management.sources.inherited');
  });
});

describe('the access diff of an appointment', () => {
  const manager = (relationshipId: string, source: ManagerSource, name: string | null = relationshipId.toUpperCase()) => ({ relationshipId, personId: `p-${relationshipId}`, name, source });
  const entry = (relationshipId: string, before: ReturnType<typeof manager> | null, after: ReturnType<typeof manager> | null) => ({
    relationshipId, personId: `p-${relationshipId}`, name: relationshipId, before, after,
  });
  const copy = {
    holder: (holder: { name: string | null; gained: number; lost: number }) => `${holder.name ?? '?'} +${holder.gained} -${holder.lost}`,
    unmanaged: 'Without a manager',
    source: (source: ManagerSource) => source,
    people: 'People',
    count: (count: number) => `${count}`,
  };

  // An Acting Manager over a headship: the head's reports move to the acting holder, who keeps their own manager.
  const acting = {
    on: '2026-12-01',
    changes: [
      entry('r1', manager('head', 'unit_head'), manager('acting', 'acting')),
      entry('r2', manager('head', 'unit_head'), manager('acting', 'acting')),
      entry('r3', manager('head', 'unit_head'), manager('acting', 'acting')),
    ],
    hidden: 2,
  };

  it('counts, for the manager access, the people with a manager before and after and the pairs gained and lost', () => {
    const view = accessDiffView(acting);
    expect(view).toMatchObject({ on: '2026-12-01', people: 3, hidden: 2, empty: false, unmanaged: null });
    expect(view.reach).toEqual({ before: 3, after: 3, gained: 3, lost: 3 });
  });

  it('gives each manager whose reports change their counts before and after, by how they manage, in the order they appear', () => {
    const view = accessDiffView(acting);
    expect(view.holders).toEqual([
      { key: 'head', name: 'HEAD', before: 3, after: 0, gained: 0, lost: 3, sources: [{ source: 'unit_head', before: 3, after: 0 }] },
      { key: 'acting', name: 'ACTING', before: 0, after: 3, gained: 3, lost: 0, sources: [{ source: 'acting', before: 0, after: 3 }] },
    ]);
  });

  it('keeps a manager who stays but changes how they manage, without a gain or a loss', () => {
    const view = accessDiffView({ on: '2026-12-01', changes: [entry('r1', manager('m', 'inherited'), manager('m', 'unit_head'))], hidden: 0 });
    expect(view.holders).toEqual([{
      key: 'm', name: 'M', before: 1, after: 1, gained: 0, lost: 0,
      sources: [{ source: 'unit_head', before: 0, after: 1 }, { source: 'inherited', before: 1, after: 0 }],
    }]);
    expect(view.reach).toEqual({ before: 1, after: 1, gained: 0, lost: 0 });
  });

  it('counts the people left without a manager, or given one, apart', () => {
    const view = accessDiffView({
      on: '2026-12-01',
      changes: [entry('r1', manager('m', 'unit_head'), null), entry('r2', null, manager('n', 'explicit')), entry('r3', null, manager('n', 'explicit'))],
      hidden: 0,
    });
    expect(view.unmanaged).toEqual({ before: 2, after: 1 });
    expect(view.reach).toEqual({ before: 1, after: 2, gained: 2, lost: 1 });
    expect(holderGroups(view, copy).at(-1)).toEqual({
      key: 'unmanaged', label: 'Without a manager', rows: [{ label: 'People', before: '2', after: '1', changed: true }],
    });
  });

  it('is empty only when nothing changes, seen or hidden', () => {
    expect(accessDiffView({ on: '2026-12-01', changes: [], hidden: 0 })).toMatchObject({ empty: true, holders: [], reach: { before: 0, after: 0, gained: 0, lost: 0 } });
    expect(accessDiffView({ on: '2026-12-01', changes: [], hidden: 1 })).toMatchObject({ empty: false, people: 0, hidden: 1 });
  });

  it('keeps a manager without a name, named from a later entry when one has it', () => {
    const view = accessDiffView({
      on: '2026-12-01',
      changes: [entry('r1', manager('m', 'unit_head', null), null), entry('r2', manager('m', 'unit_head', 'Marta'), null)],
      hidden: 0,
    });
    expect(view.holders[0]).toMatchObject({ key: 'm', name: 'Marta', before: 2 });
  });

  it('draws one DiffPane group per manager, one row per way of managing, marked changed when the count moves', () => {
    expect(holderGroups(accessDiffView(acting), copy)).toEqual([
      { key: 'head', label: 'HEAD +0 -3', rows: [{ label: 'unit_head', before: '3', after: '0', changed: true }] },
      { key: 'acting', label: 'ACTING +3 -0', rows: [{ label: 'acting', before: '0', after: '3', changed: true }] },
    ]);
  });
});
