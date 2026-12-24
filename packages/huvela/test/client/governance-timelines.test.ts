/**
 * The governance timelines: where a legal deadline stands, the lifecycles of a request and of an
 * incident as stage tracks, and the audit rows grouped by day.
 */
import { describe, expect, it } from 'vitest';
import { daysUntil, deadlineState, deadlineToday, nearestDuty } from '../../app/areas/governance/deadlines';
import { dayOf, groupByDay } from '../../app/areas/governance/timeline';
import { incidentTrack, requestTrack } from '../../app/areas/governance/tracks';
import type { IncidentRow, RequestRow } from '../../app/areas/governance/types';

const today = '2026-11-14';
const t = (key: string, values?: Record<string, unknown>) => (values ? `${key}:${JSON.stringify(values)}` : key);

describe('deadlineState', () => {
  it('is on time more than three days before the deadline', () => {
    expect(deadlineState('2026-11-18', today)).toBe('on_time');
    expect(deadlineState('2026-12-29', today)).toBe('on_time');
  });

  it('is due soon from three days before the deadline to the day itself', () => {
    expect(deadlineState('2026-11-17', today)).toBe('due_soon');
    expect(deadlineState('2026-11-15', today)).toBe('due_soon');
    expect(deadlineState(today, today)).toBe('due_soon');
  });

  it('is overdue from the day after the deadline', () => {
    expect(deadlineState('2026-11-13', today)).toBe('overdue');
    expect(deadlineState('2025-11-14', today)).toBe('overdue');
  });

  it('counts whole calendar days across months and a daylight-saving change', () => {
    expect(daysUntil('2026-12-01', '2026-11-30')).toBe(1);
    expect(daysUntil('2026-03-08', '2026-03-09')).toBe(-1);
    expect(daysUntil('2027-01-01', '2026-12-25')).toBe(7);
  });

  it('refuses what is not a local date', () => {
    expect(() => deadlineState('14/11/2026', today)).toThrow(RangeError);
  });

  it('takes today as the UTC date, as the server does', () => {
    expect(deadlineToday(new Date('2026-11-14T23:30:00-03:00'))).toBe('2026-11-15');
  });
});

describe('nearestDuty', () => {
  const duty = (dutyName: 'authority' | 'subjects', standing: IncidentRow['duties'][number]['standing'], dueOn: string | null) => ({ duty: dutyName, standing, dueOn, notifiedOn: null, deadline: null });

  it('is the pending communication that falls due first', () => {
    expect(nearestDuty({ state: 'assessed', duties: [duty('authority', 'due', '2026-11-19'), duty('subjects', 'overdue', '2026-11-12')] })?.duty).toBe('subjects');
  });

  it('leaves out communications made, and an incident closed', () => {
    expect(nearestDuty({ state: 'assessed', duties: [duty('authority', 'done', '2026-11-10'), duty('subjects', 'due', '2026-11-17')] })?.duty).toBe('subjects');
    expect(nearestDuty({ state: 'closed', duties: [duty('authority', 'due', '2026-11-17')] })).toBeNull();
    expect(nearestDuty({ state: 'open', duties: [duty('authority', 'awaiting_assessment', null)] })).toBeNull();
  });
});

const request: Parameters<typeof requestTrack>[0] = {
  state: 'open',
  outcome: null,
  dueOn: '2026-11-10',
  exportedAt: null,
  registeredAt: '2026-10-26T13:00:00.000Z',
  registeredByName: 'Helena Prado',
  closedAt: null,
  closedByName: null,
} satisfies Partial<RequestRow>;

describe('requestTrack', () => {
  it('stands on "received" while open, with the deadline on the answer, marked overdue once past', () => {
    const track = requestTrack(request, today, t);
    expect(track.map(stage => [stage.id, stage.state])).toEqual([['received', 'current'], ['in_progress', 'waiting'], ['answered', 'waiting']]);
    expect(track[0]?.actors).toEqual([{ name: 'Helena Prado', at: request.registeredAt }]);
    expect(track[2]).toMatchObject({ dueOn: '2026-11-10', overdue: true });
    expect(requestTrack({ ...request, dueOn: '2026-11-20' }, today, t)[2]?.overdue).toBe(false);
  });

  it('stands on "in progress" once the data was gathered', () => {
    const track = requestTrack({ ...request, state: 'in_progress', exportedAt: '2026-11-12T10:00:00.000Z' }, today, t);
    expect(track.map(stage => stage.state)).toEqual(['done', 'current', 'waiting']);
    expect(track[1]?.stateLabel).toBe('huvela.governance.track.request.gathered');
  });

  it('ends "answered" with its outcome when fulfilled, and "closed" when refused, without a deadline', () => {
    const closed = { ...request, state: 'closed' as const, exportedAt: '2026-11-12T10:00:00.000Z', closedAt: '2026-11-13T10:00:00.000Z', closedByName: 'Helena Prado' };
    const fulfilled = requestTrack({ ...closed, outcome: 'fulfilled' }, today, t);
    expect(fulfilled.map(stage => stage.state)).toEqual(['done', 'done', 'done']);
    expect(fulfilled[2]).toMatchObject({ label: 'huvela.governance.track.request.answered', stateLabel: 'huvela.governance.outcomes.fulfilled', dueOn: null, overdue: false });
    expect(fulfilled[2]?.actors).toEqual([{ name: 'Helena Prado', at: closed.closedAt }]);
    const refused = requestTrack({ ...closed, outcome: 'refused', exportedAt: null }, today, t);
    expect(refused[2]?.label).toBe('huvela.governance.track.request.closed');
    expect(refused[1]).toMatchObject({ state: 'skipped', stateLabel: 'huvela.governance.track.request.not_gathered' });
  });

  it('names no actor it does not know', () => {
    expect(requestTrack({ ...request, registeredByName: null }, today, t)[0]?.actors).toEqual([]);
  });
});

const duties = (authority: IncidentRow['duties'][number]['standing'], subjects: IncidentRow['duties'][number]['standing']): IncidentRow['duties'] => [
  { duty: 'authority', standing: authority, dueOn: '2026-11-11', notifiedOn: authority === 'done' ? '2026-11-10' : null, deadline: null },
  { duty: 'subjects', standing: subjects, dueOn: '2026-11-17', notifiedOn: subjects === 'done' ? '2026-11-12' : null, deadline: null },
];
const incident: Parameters<typeof incidentTrack>[0] = {
  state: 'open',
  relevantRisk: null,
  duties: duties('overdue', 'awaiting_assessment'),
  recordedAt: '2026-11-06T13:00:00.000Z',
  recordedByName: 'Helena Prado',
  assessedAt: null,
  assessedByName: null,
};

describe('incidentTrack', () => {
  it('stands on "recorded" before the assessment, with the deadlines already running on the communication', () => {
    const track = incidentTrack(incident, today, t);
    expect(track.map(stage => [stage.id, stage.state])).toEqual([['recorded', 'current'], ['assessed', 'waiting'], ['communicated', 'waiting'], ['closed', 'waiting']]);
    expect(track[2]).toMatchObject({ dueOn: '2026-11-11', overdue: true });
  });

  it('stands on "communicated" while a communication is owed, counting those made', () => {
    const track = incidentTrack({ ...incident, state: 'assessed', relevantRisk: true, assessedAt: '2026-11-07T10:00:00.000Z', assessedByName: 'Helena Prado', duties: duties('done', 'due') }, today, t);
    expect(track.map(stage => stage.state)).toEqual(['done', 'done', 'current', 'waiting']);
    expect(track[1]).toMatchObject({ stateLabel: 'huvela.governance.incidents.assess.relevant', actors: [{ name: 'Helena Prado', at: '2026-11-07T10:00:00.000Z' }] });
    expect(track[2]).toMatchObject({ stateLabel: 'huvela.governance.track.incident.made:{"made":1,"of":2}', dueOn: '2026-11-17', overdue: false });
  });

  it('skips the communication of an incident without relevant risk', () => {
    const track = incidentTrack({ ...incident, state: 'assessed', relevantRisk: false, duties: [] }, today, t);
    expect(track.map(stage => stage.state)).toEqual(['done', 'done', 'skipped', 'waiting']);
    expect(track[2]).toMatchObject({ stateLabel: 'huvela.governance.incidents.none_owed', dueOn: null, overdue: false });
  });

  it('is done throughout once closed', () => {
    const track = incidentTrack({ ...incident, state: 'closed', relevantRisk: true, duties: duties('done', 'done') }, today, t);
    expect(track.map(stage => stage.state)).toEqual(['done', 'done', 'done', 'done']);
    expect(track[2]?.dueOn).toBeNull();
  });
});

describe('groupByDay', () => {
  const rows = [
    { id: 'a', at: '2026-11-14T13:00:00.000Z' },
    { id: 'b', at: '2026-11-14T02:30:00.000Z' },
    { id: 'c', at: '2026-11-13T20:00:00.000Z' },
  ];

  it('groups rows by the day they happened in the viewer\'s zone, keeping their order', () => {
    expect(groupByDay(rows, row => row.at, 'America/Sao_Paulo').map(group => [group.day, group.items.map(row => row.id)])).toEqual([
      ['2026-11-14', ['a']],
      ['2026-11-13', ['b', 'c']],
    ]);
    expect(groupByDay(rows, row => row.at, 'UTC').map(group => [group.day, group.items.map(row => row.id)])).toEqual([
      ['2026-11-14', ['a', 'b']],
      ['2026-11-13', ['c']],
    ]);
  });

  it('gives no group for no rows, and refuses what is not an instant', () => {
    expect(groupByDay([], (row: { at: string }) => row.at)).toEqual([]);
    expect(() => dayOf('yesterday')).toThrow(RangeError);
  });
});
