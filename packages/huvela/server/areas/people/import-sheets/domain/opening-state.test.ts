import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { ENDED_GROUPS, OPENING_GROUPS, openingPlan, parseAllocation, pastRetention } from './opening-state';

const day = (text: string) => LocalDate.parse(text);
const CUTOVER = day('2026-10-01');

describe('the Opening State plan', () => {
  it('starts the status on the real admission date and every other group on the cutover date', () => {
    const plan = openingPlan({ admission: day('2019-03-11'), lastDay: null, cutover: CUTOVER, groups: [...OPENING_GROUPS] });
    expect(plan).toEqual({
      status: [{ from: '2019-03-11', status: 'active' }],
      facts: OPENING_GROUPS.map(group => ({ group, from: '2026-10-01' })),
      dropped: [],
    });
  });

  it('uses a "since" date the customer vouches for, never before the admission nor after the cutover', () => {
    const plan = openingPlan({ admission: day('2019-03-11'), lastDay: null, cutover: CUTOVER, groups: ['contract_terms', 'assignment'], since: { assignment: day('2024-02-01') } });
    expect(plan).toMatchObject({ facts: [{ group: 'contract_terms', from: '2026-10-01' }, { group: 'assignment', from: '2024-02-01' }] });
    expect(openingPlan({ admission: day('2019-03-11'), lastDay: null, cutover: CUTOVER, groups: ['assignment'], since: { assignment: day('2019-01-01') } }))
      .toEqual({ problem: 'since_before_admission', group: 'assignment' });
    expect(openingPlan({ admission: day('2019-03-11'), lastDay: null, cutover: CUTOVER, groups: ['assignment'], since: { assignment: day('2026-11-01') } }))
      .toEqual({ problem: 'since_after_cutover', group: 'assignment' });
  });

  it('starts the facts of someone admitted after the cutover on their admission', () => {
    const plan = openingPlan({ admission: day('2026-11-02'), lastDay: null, cutover: CUTOVER, groups: ['contract_terms'] });
    expect(plan).toMatchObject({ status: [{ from: '2026-11-02', status: 'active' }], facts: [{ group: 'contract_terms', from: '2026-11-02' }] });
  });

  it('ends the status the day after the last day and keeps only what rehire detection needs for someone who left before the cutover', () => {
    const plan = openingPlan({ admission: day('2015-05-04'), lastDay: day('2025-12-19'), cutover: CUTOVER, groups: [...OPENING_GROUPS] });
    expect(plan).toEqual({
      status: [{ from: '2015-05-04', status: 'active' }, { from: '2025-12-20', status: 'ended' }],
      facts: ENDED_GROUPS.map(group => ({ group, from: '2025-12-19' })),
      dropped: ['work_setting', 'cost_allocation'],
    });
    expect(openingPlan({ admission: day('2015-05-04'), lastDay: day('2015-01-01'), cutover: CUTOVER, groups: [] })).toEqual({ problem: 'last_day_before_admission' });
    expect(openingPlan({ admission: day('2015-05-04'), lastDay: day('2025-12-19'), cutover: CUTOVER, groups: ['assignment'], since: { assignment: day('2026-01-05') } }))
      .toEqual({ problem: 'since_after_last_day', group: 'assignment' });
  });

  it('keeps every group of someone whose last day is still ahead, from the cutover', () => {
    const plan = openingPlan({ admission: day('2020-01-02'), lastDay: day('2026-12-31'), cutover: CUTOVER, groups: ['contract_terms', 'work_setting'] });
    expect(plan).toMatchObject({
      status: [{ from: '2020-01-02', status: 'active' }, { from: '2027-01-01', status: 'ended' }],
      facts: [{ group: 'contract_terms', from: '2026-10-01' }, { group: 'work_setting', from: '2026-10-01' }],
      dropped: [],
    });
  });

  it('never plans a Movement', () => {
    const plan = openingPlan({ admission: day('2019-03-11'), lastDay: null, cutover: CUTOVER, groups: [...OPENING_GROUPS] });
    expect(Object.keys(plan).sort()).toEqual(['dropped', 'facts', 'status']);
  });
});

describe('the past-retention warning', () => {
  it('fires once the minimum after the day after the last day has run out', () => {
    expect(pastRetention({ lastDay: day('2015-06-30'), months: 120, today: day('2026-11-14') })).toBe(true);
    expect(pastRetention({ lastDay: day('2020-06-30'), months: 120, today: day('2026-11-14') })).toBe(false);
    expect(pastRetention({ lastDay: day('2016-11-12'), months: 120, today: day('2026-11-14') })).toBe(true);
    expect(pastRetention({ lastDay: day('2016-11-14'), months: 120, today: day('2026-11-14') })).toBe(false);
  });

  it('never fires for someone still employed or without a minimum in the pack', () => {
    expect(pastRetention({ lastDay: null, months: 60, today: day('2026-11-14') })).toBe(false);
    expect(pastRetention({ lastDay: day('2000-01-01'), months: null, today: day('2026-11-14') })).toBe(false);
  });
});

describe('the cost allocation cell', () => {
  it('reads one code as the whole cost and several as exact shares', () => {
    expect(parseAllocation('CC-01')).toEqual({ shares: [{ code: 'CC-01', share: '1' }] });
    expect(parseAllocation('CC-01:0.6; CC-02:0,4')).toEqual({ shares: [{ code: 'CC-01', share: '0.6' }, { code: 'CC-02', share: '0.4' }] });
    expect(parseAllocation('CC-01:60%')).toEqual({ problem: 'allocation_format' });
    expect(parseAllocation(' ; ')).toEqual({ problem: 'allocation_format' });
  });
});
