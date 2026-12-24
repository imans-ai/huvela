/**
 * The pure logic of the request screens (`app/areas/time-off/requests/forms.ts`): the body the
 * form sends, the team timeline as lanes (requests waiting striped, the type only when shown), the
 * count of people away per day, and the list by day that is the timeline's twin.
 */
import { describe, expect, it } from 'vitest';
import { awayPerDay, bodyOf, emptyRequest, groupByDay, previewable, requestSchema, teamLanes } from '../../app/areas/time-off/requests/forms';
import type { TeamAwayItem, TeamTimeOffView } from '../../app/areas/time-off/requests/types';

const away = (input: Partial<TeamAwayItem> & Pick<TeamAwayItem, 'relationshipId' | 'from' | 'to'>): TeamAwayItem => ({
  absenceId: `${input.relationshipId}:${input.from}`,
  type: null,
  coverage: 'full_day',
  dayPart: 'full',
  startTime: null,
  endTime: null,
  state: 'confirmed',
  name: input.relationshipId,
  ...input,
});

const view: Pick<TeamTimeOffView, 'members' | 'away' | 'pending'> = {
  members: [{ relationshipId: 'ana', name: 'Ana' }, { relationshipId: 'bruno', name: 'Bruno' }],
  away: [
    away({ relationshipId: 'ana', from: '2026-12-01', to: '2026-12-03', type: { code: 'generic.annual_leave', labelKey: 'huvela.x', labels: {} } }),
    away({ relationshipId: 'bruno', from: '2026-12-02', to: '2026-12-02', state: 'reported' }),
    away({ relationshipId: 'bruno', from: '2026-12-04', to: '2026-12-04', coverage: 'partial', dayPart: 'first_half' }),
  ],
  pending: [{
    id: 'request-1', number: '2026/00001', kind: 'request', state: 'pending', phase: null, type: null, from: '2026-12-07', to: '2026-12-08',
    quantity: '2', unit: 'working_days', quantityAssumed: false, requestedBy: 'self', version: 2, relationshipId: 'ana', name: 'Ana', caseId: 'case-1',
  }],
};

describe('the request form', () => {
  it('reports reversed dates on the end field in the current locale', () => {
    const result = requestSchema(key => key.endsWith('.ends_before_start') ? 'O último dia vem antes do primeiro.' : key)
      .safeParse({ ...emptyRequest('2026-12-05', 'generic.day_off'), endsOn: '2026-12-04' });
    expect(result.error?.issues).toMatchObject([{ path: ['endsOn'], message: 'O último dia vem antes do primeiro.' }]);
  });
  it('sends one period, a part of a day on one date, and no empty note', () => {
    const state = { ...emptyRequest('2026-12-01', 'generic.annual_leave'), endsOn: '2026-12-04', dayPart: 'first_half' as const, note: '  ' };
    expect(bodyOf(state, 'rel-1')).toEqual({
      relationshipId: 'rel-1', absenceTypeCode: 'generic.annual_leave', periods: [{ startsOn: '2026-12-01', endsOn: '2026-12-01', dayPart: 'first_half' }], note: null,
    });
    expect(previewable({ ...emptyRequest('2026-12-05', 'x'), endsOn: '2026-12-01' })).toBe(false);
    expect(previewable(emptyRequest('2026-12-05', 'x'))).toBe(true);
  });
});

describe('the team timeline', () => {
  it('draws a lane per report, absences named only when shown, requests waiting striped and linked', () => {
    const lanes = teamLanes(view, { away: item => item.type?.code ?? 'Away', pending: 'Waiting', partOfDay: 'Part of the day', awaitingConfirmation: 'Awaiting confirmation' });
    expect(lanes.map(lane => [lane.id, lane.segments.map(segment => [segment.label, segment.from, segment.to, segment.pattern ?? null])])).toEqual([
      ['ana', [['generic.annual_leave', '2026-12-01', '2026-12-04', null], ['Waiting', '2026-12-07', '2026-12-09', 'striped']]],
      ['bruno', [['Away', '2026-12-02', '2026-12-03', null], ['Away', '2026-12-04', '2026-12-05', null]]],
    ]);
    expect(lanes[1]!.segments.map(segment => segment.details)).toEqual([['Awaiting confirmation'], ['Part of the day']]);
    expect(lanes[0]!.segments[1]!.href).toBe('/huvela/me/time-off/request-1');
  });

  it('counts who is away for the whole day, per day, and lists them by day', () => {
    expect(awayPerDay(view.away, '2026-12-01', '2026-12-04').map(day => day.count)).toEqual([1, 2, 1, 0]);
    expect(groupByDay(view.away, '2026-12-01', '2026-12-05').map(day => [day.date, day.items.length])).toEqual([
      ['2026-12-01', 1], ['2026-12-02', 2], ['2026-12-03', 1], ['2026-12-04', 1],
    ]);
  });
});
