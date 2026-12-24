import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { type StoredFinding, appliedAtCommunication, modalityOfReason, startsUndisclosed, strongestOutcome } from './model';
import { assessmentWindow, genericPlan } from './plan';

const day = (text: string) => LocalDate.parse(text);
const finding = (outcome: StoredFinding['outcome'], attestation: string | null = null): StoredFinding => ({
  source: 'test.source', code: 'test', outcome, attestation, attestedBy: attestation ? 'hr' : null, attestedAt: attestation ? '2026-11-14T12:00:00.000Z' : null,
});

describe('the generic plan', () => {
  it('runs a worked notice from the day it is given, with the contract\'s days or the default', () => {
    const plan = genericPlan({ notifyingParty: 'employer', givenOn: day('2026-11-16'), regime: 'worked', requestedLastDay: null, noticeDays: null }, 30);
    expect(plan).toMatchObject({ notice: { baseDays: 30, proportionalDays: 0, source: 'organization' }, lastDayWorked: '2026-12-16', terminationDate: '2026-12-16', projectedEnd: null, deadlines: [], warnings: [] });
    expect(genericPlan({ notifyingParty: 'employer', givenOn: day('2026-11-16'), regime: 'worked', requestedLastDay: null, noticeDays: 45 }, 30))
      .toMatchObject({ notice: { baseDays: 45, source: 'contract' }, lastDayWorked: '2026-12-31' });
  });

  it('keeps the day HR asked for and warns when the worked notice is shorter', () => {
    const plan = genericPlan({ notifyingParty: 'employer', givenOn: day('2026-11-16'), regime: 'worked', requestedLastDay: day('2026-11-30'), noticeDays: null }, 30);
    expect(plan.lastDayWorked).toBe('2026-11-30');
    expect(plan.warnings).toEqual([{ code: 'worked_notice_short', params: { days: 14, noticeDays: 30 } }]);
    const before = genericPlan({ notifyingParty: 'worker', givenOn: day('2026-11-16'), regime: 'none', requestedLastDay: day('2026-11-10'), noticeDays: null }, 30);
    expect(before.warnings).toEqual([{ code: 'last_day_before_notice' }]);
  });

  it('projects the end of a notice paid in lieu past the last day worked, and serves none without notice', () => {
    const lieu = genericPlan({ notifyingParty: 'employer', givenOn: day('2026-11-16'), regime: 'in_lieu', requestedLastDay: null, noticeDays: null }, 30);
    expect(lieu).toMatchObject({ lastDayWorked: '2026-11-16', terminationDate: '2026-11-16', projectedEnd: '2026-12-16' });
    expect(assessmentWindow(lieu, day('2026-11-16'))).toEqual({ from: '2026-11-16', until: '2026-12-16' });
    const none = genericPlan({ notifyingParty: 'employer', givenOn: day('2026-11-16'), regime: 'none', requestedLastDay: null, noticeDays: 60 }, 30);
    expect(none).toMatchObject({ notice: { baseDays: 0 }, lastDayWorked: '2026-11-16', projectedEnd: null });
  });
});

describe('the Dismissal Assessment outcome', () => {
  it('is the strongest finding, never clear while an unknown waits for its attestation', () => {
    expect(strongestOutcome([])).toBe('none');
    expect(strongestOutcome([finding('clear'), finding('warn')])).toBe('warn');
    expect(strongestOutcome([finding('review'), finding('block'), finding('warn')])).toBe('block');
    expect(strongestOutcome([finding('clear'), finding('unknown')])).toBe('unknown');
    expect(strongestOutcome([finding('unknown', 'Sem mandato na CIPA nem cargo sindical.'), finding('review')])).toBe('review');
    expect(strongestOutcome([finding('unknown', 'Sem mandato.')])).toBe('none');
  });
});

describe('who discloses and when a Modality applies', () => {
  it('keeps an employer\'s ending undisclosed and applies only the employer\'s dismissals at the Communication', () => {
    expect(startsUndisclosed({ modality: 'dismissal', initiator: 'line_manager' })).toBe(true);
    expect(startsUndisclosed({ modality: 'mutual_agreement', initiator: 'hr' })).toBe(true);
    expect(startsUndisclosed({ modality: 'resignation', initiator: 'worker' })).toBe(false);
    expect(startsUndisclosed({ modality: 'death', initiator: 'hr' })).toBe(false);
    expect(appliedAtCommunication('dismissal')).toBe(true);
    expect(appliedAtCommunication('early_term_break')).toBe(true);
    expect(appliedAtCommunication('resignation')).toBe(false);
    expect(appliedAtCommunication('mutual_agreement')).toBe(false);
  });

  it('reads the Modality a termination reason names, a dismissal otherwise', () => {
    expect(modalityOfReason('resignation')).toBe('resignation');
    expect(modalityOfReason('dismissal_without_cause')).toBe('dismissal');
    expect(modalityOfReason('end_of_term')).toBe('end_of_term');
    expect(modalityOfReason('retirement')).toBe('dismissal');
  });
});
