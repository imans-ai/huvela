import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import {
  CONFIRMATION_MINIMUM, DETAIL_MINIMUM, type FollowUpFacts, addWeekdays, confirmationRefusal, detailShown, followUpPaused, followUpState, reminderDays, switchAllows,
} from './followup';

const day = (text: string) => LocalDate.parse(text);

const pending: FollowUpFacts = { request: 'pending', shared: true, detail: true, opened: false, attested: false, reach: 'personal', paused: false };

describe('the state of one addressed person', () => {
  it('splits a pending request into not opened yet and opened, not confirmed', () => {
    expect(followUpState(pending)).toEqual({ state: 'not_opened', qualifier: null });
    expect(followUpState({ ...pending, opened: true })).toEqual({ state: 'opened_not_confirmed', qualifier: null });
  });

  it('shows the terminal states whatever else is known', () => {
    expect(followUpState({ ...pending, request: 'confirmed', opened: true, attested: true })).toEqual({ state: 'confirmed', qualifier: null });
    expect(followUpState({ ...pending, request: 'not_applicable', opened: true })).toEqual({ state: 'not_applicable', qualifier: null });
    expect(followUpState({ ...pending, request: 'superseded' })).toEqual({ state: 'not_applicable', qualifier: null });
  });

  it('shows told in person while an Attestation stands, hiding the split', () => {
    expect(followUpState({ ...pending, attested: true, opened: true })).toEqual({ state: 'told_in_person', qualifier: null });
    expect(followUpState({ ...pending, attested: true, reach: 'no_sign_in' })).toEqual({ state: 'told_in_person', qualifier: null });
  });

  it('replaces the split by a qualifier when it would mislead', () => {
    expect(followUpState({ ...pending, reach: 'no_sign_in' })).toEqual({ state: 'pending', qualifier: 'no_sign_in' });
    expect(followUpState({ ...pending, reach: 'kiosk_only', opened: true })).toEqual({ state: 'pending', qualifier: 'kiosk_only' });
    expect(followUpState({ ...pending, paused: true, opened: true })).toEqual({ state: 'pending', qualifier: 'paused' });
    // No sign-in wins over a pause: the person could not open it anyway.
    expect(followUpState({ ...pending, paused: true, reach: 'no_sign_in' })).toEqual({ state: 'pending', qualifier: 'no_sign_in' });
  });

  it('shows pending only when the request was not stamped shared, or the detail is withheld now', () => {
    expect(followUpState({ ...pending, shared: false, opened: true })).toEqual({ state: 'pending', qualifier: null });
    expect(followUpState({ ...pending, detail: false, opened: true })).toEqual({ state: 'pending', qualifier: null });
  });
});

describe('the switch "Show opened detail"', () => {
  it('is on unless the Organization, any Legal Entity of the person or a pack turns it off', () => {
    expect(switchAllows({ organization: true, legalEntities: [], packForcesOff: false })).toBe(true);
    expect(switchAllows({ organization: true, legalEntities: [true, true], packForcesOff: false })).toBe(true);
    expect(switchAllows({ organization: false, legalEntities: [true], packForcesOff: false })).toBe(false);
    // A person matched through two Legal Entities is shared only if both allow it.
    expect(switchAllows({ organization: true, legalEntities: [true, false], packForcesOff: false })).toBe(false);
    expect(switchAllows({ organization: true, legalEntities: [true], packForcesOff: true })).toBe(false);
  });

  it('shows the split only from ten addressed people, and never after the expiry', () => {
    expect(DETAIL_MINIMUM).toBe(10);
    expect(detailShown({ addressed: 10, expired: false, allowed: true })).toBe(true);
    expect(detailShown({ addressed: 9, expired: false, allowed: true })).toBe(false);
    expect(detailShown({ addressed: 50, expired: true, allowed: true })).toBe(false);
    expect(detailShown({ addressed: 50, expired: false, allowed: false })).toBe(false);
  });
});

describe('what may carry a confirmation', () => {
  it('refuses fewer than three addressed people and a Representatives’ Board', () => {
    expect(CONFIRMATION_MINIMUM).toBe(3);
    expect(confirmationRefusal({ addressed: 2, spaceKind: 'company' })).toBe('fewer_than_three');
    expect(confirmationRefusal({ addressed: 3, spaceKind: 'company' })).toBeNull();
    expect(confirmationRefusal({ addressed: 40, spaceKind: 'representatives_board' })).toBe('not_on_board');
  });
});

describe('deadlines', () => {
  it('reminds half-way and on the due date, once for a one-day deadline', () => {
    expect(reminderDays(5)).toEqual([2, 5]);
    expect(reminderDays(2)).toEqual([1, 2]);
    expect(reminderDays(1)).toEqual([1]);
  });

  it('counts weekdays when the reader’s calendar cannot be read', () => {
    // Friday 20 November 2026 plus one weekday is Monday 23.
    expect(addWeekdays(day('2026-11-20'), 1)).toBe('2026-11-23');
    expect(addWeekdays(day('2026-11-16'), 5)).toBe('2026-11-23');
    expect(addWeekdays(day('2026-11-16'), 0)).toBe('2026-11-16');
  });

  it('pauses while the person is away and until two business days after the return', () => {
    const today = day('2026-11-18');
    expect(followUpPaused({ today, awayToday: true, resumeOn: null })).toBe(true);
    expect(followUpPaused({ today, awayToday: false, resumeOn: day('2026-11-18') })).toBe(true);
    expect(followUpPaused({ today, awayToday: false, resumeOn: day('2026-11-17') })).toBe(false);
    expect(followUpPaused({ today, awayToday: false, resumeOn: null })).toBe(false);
  });
});
