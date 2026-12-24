import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { briefProblems, checkInDue, isMilestone, recommendationProblem, trialReviewDays, trialReviewStep } from './model';

const day = (text: string) => LocalDate.parse(text);
const EMPTY = { arrivalTime: null, timeZone: null, place: null, link: null, contactPersonId: null, contactNote: null, whatToBring: null, agenda: null, support: null };

describe('Check-ins', () => {
  it('falls due the milestone in calendar days after the start date', () => {
    expect(checkInDue(day('2026-11-23'), 30)).toBe('2026-12-23');
    expect([isMilestone(7), isMilestone(0), isMilestone(1.5), isMilestone(400)]).toEqual([true, false, false, false]);
  });
});

describe('Trial Reviews', () => {
  it('opens ten days before the term ends, escalates three days before and lapses the day after', () => {
    expect(trialReviewDays(day('2026-11-23'))).toEqual({ opensOn: '2026-11-13', escalatesOn: '2026-11-20', lapsesOn: '2026-11-24' });
  });

  it('decides what the due work does on a day; silence never decides', () => {
    const termEnd = day('2026-11-23');
    expect(trialReviewStep({ state: 'open', termEnd, today: day('2026-11-19'), escalated: false })).toBe('none');
    expect(trialReviewStep({ state: 'recommended', termEnd, today: day('2026-11-20'), escalated: false })).toBe('escalate');
    expect(trialReviewStep({ state: 'open', termEnd, today: day('2026-11-21'), escalated: true })).toBe('none');
    expect(trialReviewStep({ state: 'open', termEnd, today: day('2026-11-24'), escalated: true })).toBe('lapse');
    expect(trialReviewStep({ state: 'decided', termEnd, today: day('2026-11-30'), escalated: false })).toBe('none');
  });

  it('checks a recommendation: an extension names a later end, nothing after the end', () => {
    const base = { state: 'open' as const, termEnd: day('2026-11-23'), today: day('2026-11-15') };
    expect(recommendationProblem({ ...base, recommendation: { outcome: 'keep', extendTo: null } })).toBeNull();
    expect(recommendationProblem({ ...base, recommendation: { outcome: 'extend', extendTo: null } })).toBe('extend_to_required');
    expect(recommendationProblem({ ...base, recommendation: { outcome: 'extend', extendTo: day('2026-11-20') } })).toBe('extend_to_after_end');
    expect(recommendationProblem({ ...base, recommendation: { outcome: 'extend', extendTo: day('2027-01-07') } })).toBeNull();
    expect(recommendationProblem({ ...base, recommendation: { outcome: 'end', extendTo: day('2027-01-07') } })).toBe('extend_to_not_allowed');
    expect(recommendationProblem({ ...base, today: day('2026-11-24'), recommendation: { outcome: 'keep', extendTo: null } })).toBe('review_lapsed');
    expect(recommendationProblem({ ...base, state: 'decided', recommendation: { outcome: 'keep', extendTo: null } })).toBe('review_closed');
  });
});

describe('the First-day Brief', () => {
  it('accepts a draft with gaps and asks a released one for a time and a place or a link', () => {
    expect(briefProblems(EMPTY, { forRelease: false })).toEqual([]);
    expect(briefProblems(EMPTY, { forRelease: true }).map(problem => problem.rule)).toEqual(['brief_time_required', 'brief_place_required']);
    expect(briefProblems({ ...EMPTY, arrivalTime: '08:30', link: 'https://meet.example/abc' }, { forRelease: true })).toEqual([]);
    expect(briefProblems({ ...EMPTY, arrivalTime: '8h', link: 'http://x' }, { forRelease: false }).map(problem => problem.rule)).toEqual(['brief_time', 'brief_link']);
  });
});
