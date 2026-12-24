/**
 * The `br` pack's review of a Collective Absence (CLT arts. 133, II and 139 to 141; dataset
 * `time-off.clt-vacation` version `2017.1`), and what the acquisition replay does after a
 * collective vacation taken with proportional days. Pure functions: no database. Not legal advice.
 */
import { describe, expect, it } from 'vitest';
import type { CollectiveMemberFacts, CollectiveReviewInput, RegimeInput } from '../../../server/areas/time-off/ports';
import { LocalDate } from '../../../server/kernel/time';
import { PAID_LEAVE_TYPE, reviewCollectiveAbsence } from '../../../server/packs/br/time-off/collective';
import { evaluateCltVacation } from '../../../server/packs/br/time-off/vacation/acquisition';
import { BR_CLT_VACATION_2017 } from '../../../server/packs/br/time-off/vacation/content';

const day = (text: string) => LocalDate.parse(text);
const rules = BR_CLT_VACATION_2017;
const period = (from: string, to: string) => ({ startsOn: day(from), endsOn: day(to) });

const member = (over: Partial<CollectiveMemberFacts> = {}): CollectiveMemberFacts => ({
  relationshipId: 'rel-1' as CollectiveMemberFacts['relationshipId'],
  kind: 'employee',
  startedOn: day('2024-03-04'),
  onLeave: false,
  days: 10,
  firstDay: day('2027-01-11'),
  vestedDays: 30,
  accruing: { earnFrom: day('2026-03-04'), unjustified: 0 },
  ...over,
});

const input = (over: Partial<CollectiveReviewInput> = {}): CollectiveReviewInput => ({
  typeCode: 'br.vacation',
  category: 'vacation',
  periods: [period('2027-01-11', '2027-01-20')],
  otherPeriods: [],
  members: [member()],
  ...over,
});

const review = (over: Partial<CollectiveReviewInput> = {}) => {
  const answer = reviewCollectiveAbsence(rules, input(over), []);
  if (answer.status !== 'reviewed') throw new TypeError('expected a review');
  return answer;
};

describe('the periods of a collective vacation (art. 139, §1º)', () => {
  it('accepts up to two periods a year of at least ten days', () => {
    expect(review({ periods: [period('2027-01-11', '2027-01-20'), period('2027-07-05', '2027-07-14')] }).issues).toEqual([]);
  });

  it('refuses a period shorter than ten days and a third period in a year, counting those already approved', () => {
    expect(review({ periods: [period('2027-01-11', '2027-01-19')] }).issues).toEqual([
      { code: 'period_too_short', level: 'error', params: { period: 1, days: 9, min: 10 }, reference: 'CLT arts. 139 a 141' },
    ]);
    const issues = review({ otherPeriods: [period('2027-05-03', '2027-05-12'), period('2027-07-05', '2027-07-14')] }).issues;
    expect(issues).toEqual([{ code: 'too_many_periods', level: 'error', params: { year: 2027, count: 3, max: 2 }, reference: 'CLT arts. 139 a 141' }]);
    expect(review({ otherPeriods: [period('2026-05-04', '2026-05-13'), period('2026-07-06', '2026-07-15')] }).issues).toEqual([]);
  });
});

describe('the members', () => {
  it('excludes a member already away and one not under the CLT regime, each with a reason', () => {
    const [away, intern] = review({ members: [member({ onLeave: true }), member({ relationshipId: 'rel-2' as never, kind: 'intern' })] }).members;
    expect(away).toMatchObject({ outcome: 'exclude', exclusion: 'on_leave', paidLeaveDays: 0 });
    expect(intern).toMatchObject({ outcome: 'exclude', exclusion: 'not_covered' });
  });

  it('takes the days from a full period\'s balance, and puts the days beyond it under paid leave', () => {
    expect(review().members[0]).toMatchObject({ outcome: 'include', proportional: false, entitledDays: '30', paidLeaveDays: 0, warnings: [] });
    expect(review({ members: [member({ vestedDays: 4 })] }).members[0]).toMatchObject({ entitledDays: '4', paidLeaveDays: 6, warnings: [] });
    expect(review().paidLeaveTypeCode).toBe(PAID_LEAVE_TYPE);
  });

  it('gives a member with less than twelve months proportional days and a new acquisition period (art. 140)', () => {
    // Hired 2026-10-01: October, November and December count, ten days of January do not.
    const recent = member({ startedOn: day('2026-10-01'), vestedDays: 0, accruing: { earnFrom: day('2026-10-01'), unjustified: 0 } });
    expect(review({ members: [recent] }).members[0]).toMatchObject({
      outcome: 'include', proportional: true, entitledDays: '7.5', paidLeaveDays: 3, warnings: ['new_acquisition_period'],
    });
    // Six unjustified absences put the period in the 24-day band (art. 130, II).
    const absent = { ...recent, accruing: { earnFrom: day('2026-10-01'), unjustified: 6 } };
    expect(review({ members: [absent] }).members[0]).toMatchObject({ entitledDays: '6', paidLeaveDays: 4 });
  });

  it('warns when the paid leave would pass the thirty days that lose the period (art. 133, II), and when the balance is unknown', () => {
    const long = review({ periods: [period('2027-01-04', '2027-02-12')], members: [member({ days: 40, vestedDays: 5 })] }).members[0];
    expect(long).toMatchObject({ paidLeaveDays: 35, warnings: ['paid_leave_loses_period'] });
    expect(review({ members: [member({ vestedDays: null })] }).members[0]).toMatchObject({ entitledDays: null, paidLeaveDays: 0, warnings: ['balance_unknown'] });
  });

  it('reviews a paid stoppage without the vacation rules', () => {
    const answer = review({ typeCode: PAID_LEAVE_TYPE, category: 'other', periods: [period('2027-01-04', '2027-02-12')], members: [member({ days: 40 }), member({ relationshipId: 'rel-2' as never, onLeave: true })] });
    expect(answer.issues).toEqual([]);
    expect(answer.members.map(item => [item.outcome, item.exclusion, item.warnings])).toEqual([['include', null, ['paid_leave_loses_period']], ['exclude', 'on_leave', []]]);
  });
});

describe('the acquisition replay after a collective vacation with proportional days', () => {
  const base: RegimeInput = {
    relationship: { id: 'rel-1' as RegimeInput['relationship']['id'], start: day('2026-10-01'), end: null, kind: 'employee', category: '101' },
    anchor: null,
    segments: [],
    unjustifiedDays: [],
    parameters: {},
    asOf: day('2027-03-01'),
  };

  it('closes the period the day before, vested with its proportional days, and starts the next on the return', () => {
    const answer = evaluateCltVacation(rules, { ...base, collectiveRestarts: [{ startsOn: day('2027-01-11'), returnOn: day('2027-01-21') }] }, []);
    expect(answer.status).toBe('evaluated');
    expect(answer.status === 'evaluated' ? answer.periods.map(item => [item.sequence, item.earnFrom, item.earnTo, item.availableFrom, item.state, item.entitled]) : []).toEqual([
      [1, '2026-10-01', '2027-01-10', '2027-01-11', 'vested', '7.5'],
      [2, '2027-01-21', '2028-01-20', '2028-01-21', 'accruing', '2.5'],
    ]);
  });

  it('closes it ahead when the collective vacation is still to come', () => {
    const answer = evaluateCltVacation(rules, { ...base, asOf: day('2026-11-14'), collectiveRestarts: [{ startsOn: day('2027-01-11'), returnOn: day('2027-01-21') }] }, []);
    expect(answer.status === 'evaluated' ? answer.periods.map(item => [item.sequence, item.earnTo, item.state, item.entitled]) : []).toEqual([[1, '2027-01-10', 'vested', '7.5']]);
  });

  it('is the plain replay without one', () => {
    const answer = evaluateCltVacation(rules, base, []);
    expect(answer.status === 'evaluated' ? answer.periods.map(item => [item.sequence, item.earnTo, item.state]) : []).toEqual([[1, '2027-09-30', 'accruing']]);
  });
});
