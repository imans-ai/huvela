/**
 * The pure logic of the Collective Absence and Blackout Period screens
 * (`app/areas/time-off/programming/collective/logic.ts`): the year as two lanes, the members
 * grouped by what happens to them, and the day counts.
 */
import { describe, expect, it } from 'vitest';
import type { BlackoutView } from '../../app/areas/time-off/programming/blackouts/types';
import { calendarDays, memberGroups, nextDay, pictureLanes } from '../../app/areas/time-off/programming/collective/logic';
import type { CollectiveMember, CollectiveSummary } from '../../app/areas/time-off/programming/collective/types';

const collective = (input: Partial<CollectiveSummary> & Pick<CollectiveSummary, 'id' | 'state'>): CollectiveSummary => ({
  legalEntityId: 'le-1',
  name: 'Férias coletivas',
  typeCode: 'br.vacation',
  typeLabelKey: null,
  typeLabels: {},
  scopeKind: 'units',
  scope: [{ id: 'unit-1', name: 'Fábrica' }],
  periods: [{ startsOn: '2027-01-11', endsOn: '2027-01-20' }],
  counts: null,
  version: 1,
  ...input,
});

const blackout = (input: Partial<BlackoutView> & Pick<BlackoutView, 'id' | 'effect'>): BlackoutView => ({
  legalEntityId: 'le-1',
  scopeKind: 'unit',
  scopeId: 'unit-2',
  scopeName: 'Vendas',
  name: 'Fecho do trimestre',
  startsOn: '2026-12-14',
  endsOn: '2026-12-31',
  categories: [],
  typeCodes: [],
  exceptions: [],
  active: true,
  version: 1,
  ...input,
});

const member = (input: Partial<CollectiveMember> & Pick<CollectiveMember, 'relationshipId' | 'outcome'>): CollectiveMember => ({
  personId: `person-${input.relationshipId}`,
  personName: null,
  reason: null,
  proportional: false,
  entitledDays: null,
  days: 10,
  paidLeaveDays: 0,
  warnings: [],
  periods: [],
  ...input,
});

const words = {
  collectiveLane: 'Collective Absences',
  blackoutLane: 'Blackout Periods',
  state: (state: string) => `state:${state}`,
  effect: (effect: string) => `effect:${effect}`,
  scope: (name: string | null) => name ?? 'unknown',
};

describe('the year as two lanes', () => {
  it('draws each period of a Collective Absence, solid once applied, and leaves cancelled and rejected ones out', () => {
    const lanes = pictureLanes([
      collective({ id: 'a', state: 'applied' }),
      collective({ id: 'b', state: 'pending', periods: [{ startsOn: '2027-07-05', endsOn: '2027-07-14' }, { startsOn: '2027-12-20', endsOn: '2027-12-31' }] }),
      collective({ id: 'c', state: 'cancelled' }),
      collective({ id: 'd', state: 'rejected' }),
    ], [], words, id => `/huvela/time-off/collective/${id}`);
    expect(lanes[0]?.segments.map(segment => [segment.id, segment.from, segment.to, segment.tone, segment.pattern ?? null, segment.href])).toEqual([
      ['a:0', '2027-01-11', '2027-01-21', 'primary', null, '/huvela/time-off/collective/a'],
      ['b:0', '2027-07-05', '2027-07-15', 'info', 'dashed', '/huvela/time-off/collective/b'],
      ['b:1', '2027-12-20', '2028-01-01', 'info', 'dashed', '/huvela/time-off/collective/b'],
    ]);
    expect(lanes[0]?.segments[0]?.details).toEqual(['state:applied', 'Fábrica']);
  });

  it('tells a block from a warning by a pattern and a word, never by colour alone, and leaves ended ones out', () => {
    const lanes = pictureLanes([], [blackout({ id: 'x', effect: 'block' }), blackout({ id: 'y', effect: 'warn' }), blackout({ id: 'z', effect: 'warn', active: false })], words, id => id);
    expect(lanes[1]?.segments.map(segment => [segment.id, segment.label, segment.pattern, segment.to])).toEqual([
      ['x', 'Fecho do trimestre · effect:block', 'striped', '2027-01-01'],
      ['y', 'Fecho do trimestre · effect:warn', 'dashed', '2027-01-01'],
    ]);
  });
});

describe('the members', () => {
  it('are grouped by what happens to them, each group by name', () => {
    const groups = memberGroups([
      member({ relationshipId: '1', outcome: 'included', personName: 'Zélia' }),
      member({ relationshipId: '2', outcome: 'excluded', personName: 'Bruno' }),
      member({ relationshipId: '3', outcome: 'include', personName: 'Ana' }),
      member({ relationshipId: '4', outcome: 'failed', personName: 'Caio' }),
    ]);
    expect(groups.in.map(item => item.personName)).toEqual(['Ana', 'Zélia']);
    expect(groups.out.map(item => item.personName)).toEqual(['Bruno']);
    expect(groups.failed.map(item => item.personName)).toEqual(['Caio']);
  });
});

describe('dates', () => {
  it('counts calendar days with both ends and steps to the next day across a year', () => {
    expect(calendarDays([{ startsOn: '2027-02-25', endsOn: '2027-03-06' }, { startsOn: '2027-07-05', endsOn: '2027-07-14' }])).toBe(20);
    expect(nextDay('2026-12-31')).toBe('2027-01-01');
  });
});
