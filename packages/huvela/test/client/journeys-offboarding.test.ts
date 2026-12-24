import { describe, expect, it } from 'vitest';
import { caseStages, noticeEntries, noticeLanes, sourceLabelKey } from '../../app/areas/journeys/offboarding/types';
import type { NoticeView } from '../../app/areas/journeys/offboarding/types';

const notice = (over: Partial<NoticeView> = {}): NoticeView => ({
  revision: 1,
  notifyingParty: 'employer',
  givenAt: '2026-03-02T12:00:00Z',
  givenOn: '2026-03-02',
  communicated: false,
  regime: 'worked',
  baseDays: 30,
  proportionalDays: 3,
  source: 'law',
  reducedHoursOption: null,
  lastDayWorked: '2026-04-04',
  terminationDate: '2026-04-04',
  projectedEnd: null,
  deadlines: [{ code: 'settlement_payment', owner: 'payroll', due: '2026-04-14', reference: 'termination_date', waivable: false }],
  warnings: [],
  pack: 'br',
  createdAt: '2026-03-01T12:00:00Z',
  ...over,
});

describe('the Offboarding Case on the client', () => {
  it('draws the road of the case, done before its state and stopped when withdrawn', () => {
    expect(caseStages('deciding', step => step).map(stage => stage.state)).toEqual(['done', 'current', 'waiting', 'waiting', 'waiting']);
    expect(caseStages('requested', step => step)[0]!.state).toBe('current');
    expect(caseStages('closed', step => step).every(stage => stage.state === 'done')).toBe(true);
    expect(caseStages('withdrawn', step => step).map(stage => stage.state)).toEqual(['blocked', 'skipped', 'skipped', 'skipped', 'skipped']);
  });

  it('lists the dates of the notice and its deadlines in order, each with its source', () => {
    const entries = noticeEntries(notice(), null);
    expect(entries.map(entry => [entry.id, entry.on, entry.source])).toEqual([
      ['given', '2026-03-02', 'notice'],
      ['last_day', '2026-04-04', 'notice'],
      ['deadline:settlement_payment', '2026-04-14', 'deadline'],
    ]);
    const inLieu = noticeEntries(notice({ regime: 'in_lieu', lastDayWorked: '2026-03-02', terminationDate: '2026-03-02', projectedEnd: '2026-04-04' }), '2026-03-02T12:00:00Z');
    expect(inLieu.find(entry => entry.id === 'given')!.source).toBe('communication');
    expect(inLieu.map(entry => entry.id)).toContain('projected_end');
  });

  it('puts the notice period on one lane and the deadlines on another, the period dashed when paid in lieu', () => {
    const view = notice({ regime: 'in_lieu', projectedEnd: '2026-04-04', lastDayWorked: '2026-03-02', terminationDate: '2026-03-02' });
    const lanes = noticeLanes(view, noticeEntries(view, null), { notice: 'Notice', deadlines: 'Deadlines', label: entry => entry.id, regime: 'In lieu' });
    expect(lanes.map(lane => lane.id)).toEqual(['notice', 'deadlines']);
    expect(lanes[0]!.segments[0]).toMatchObject({ from: '2026-03-02', to: '2026-04-05', pattern: 'dashed' });
    expect(lanes[1]!.markers!.map(marker => marker.id)).toEqual(['deadline:settlement_payment']);
  });

  it('names the known protection sources and shows any other by its code', () => {
    expect(sourceLabelKey('time-off.protection_facts')).toBe('huvela.journeys.offboarding.assessment.sources.time_off_protection_facts');
    expect(sourceLabelKey('safety.committee')).toBeNull();
  });
});
