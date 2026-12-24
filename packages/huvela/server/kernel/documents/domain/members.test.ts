import { describe, expect, it } from 'vitest';
import { FOLLOW_UP_STATES, acceptanceState, followUpState, noFollowUp } from './members';

describe('acceptanceState', () => {
  it('is not required of a Person outside the member list, whatever they accepted', () => {
    expect(acceptanceState({ member: false, acceptedCurrent: false })).toBe('not_required');
    expect(acceptanceState({ member: false, acceptedCurrent: true })).toBe('not_required');
  });

  it('is accepted or pending for a member, by the version in force only', () => {
    expect(acceptanceState({ member: true, acceptedCurrent: true })).toBe('accepted');
    expect(acceptanceState({ member: true, acceptedCurrent: false })).toBe('pending');
  });
});

describe('followUpState', () => {
  const base = { accepted: false, asked: true, signsIn: true, kioskOnly: false };

  it('is accepted only when that version was accepted, however the member could reach it', () => {
    expect(followUpState({ ...base, accepted: true })).toBe('accepted');
    expect(followUpState({ ...base, accepted: true, signsIn: false })).toBe('accepted');
  });

  it('is not applicable to a member never asked for the version', () => {
    expect(followUpState({ ...base, asked: false })).toBe('not_applicable');
    expect(followUpState({ ...base, asked: false, signsIn: false })).toBe('not_applicable');
  });

  it('splits an unanswered request by how the member could accept it', () => {
    expect(followUpState(base)).toBe('pending');
    expect(followUpState({ ...base, kioskOnly: true })).toBe('pending');
    expect(followUpState({ ...base, signsIn: false, kioskOnly: true })).toBe('kiosk_only');
    expect(followUpState({ ...base, signsIn: false })).toBe('no_sign_in');
  });

  it('starts every state at zero', () => {
    expect(Object.keys(noFollowUp()).sort()).toEqual([...FOLLOW_UP_STATES].sort());
    expect(Object.values(noFollowUp()).every(count => count === 0)).toBe(true);
  });
});
