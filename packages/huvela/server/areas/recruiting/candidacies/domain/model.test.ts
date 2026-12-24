import { describe, expect, it } from 'vitest';
import { closeCheck, identityRevealed, mayWriteNote, moveCheck, ownStatus, reopenCheck, sightOf } from './model';

const stage = (id: string, kind: 'application' | 'screening' | 'interview' | 'decision' | 'offer', index: number | null) => ({ id, kind, index });
const move = (overrides: Partial<Parameters<typeof moveCheck>[0]> = {}) => moveCheck({
  state: 'active',
  openingTakesMoves: true,
  from: stage('a', 'application', 0),
  to: stage('b', 'screening', 1),
  advanceDecided: false,
  ...overrides,
});

describe('the guards of a move', () => {
  it('moves to the next stage without a warning', () => {
    expect(move()).toEqual({ ok: true, warning: null });
  });

  it('warns on a backward move and on a skip, and moves', () => {
    expect(move({ from: stage('b', 'screening', 1), to: stage('a', 'application', 0) })).toEqual({ ok: true, warning: 'backward' });
    expect(move({ to: stage('c', 'interview', 2) })).toEqual({ ok: true, warning: 'skip' });
  });

  it('refuses a closed Candidacy, the same stage and a retired stage', () => {
    expect(move({ state: 'closed' })).toEqual({ ok: false, rule: 'candidacy_closed' });
    expect(move({ to: stage('a', 'application', 0) })).toEqual({ ok: false, rule: 'same_stage' });
    expect(move({ to: stage('x', 'screening', null) })).toEqual({ ok: false, rule: 'stage_retired' });
  });

  it('moves nothing on an Opening that is filled, closed or cancelled', () => {
    expect(move({ openingTakesMoves: false })).toEqual({ ok: false, rule: 'opening_not_live' });
  });

  it('enters the offer stage only after a Decision to advance', () => {
    expect(move({ to: stage('o', 'offer', 1) })).toEqual({ ok: false, rule: 'offer_needs_decision' });
    expect(move({ to: stage('o', 'offer', 1), advanceDecided: true })).toEqual({ ok: true, warning: null });
  });
});

describe('the guards of a close and a reopen', () => {
  const reason = { outcome: 'rejected' as const, active: true, requiresNote: false, code: 'requirements_not_met' };

  it('closes an active Candidacy with an active reason', () => {
    expect(closeCheck({ state: 'active', reason, note: null })).toEqual({ ok: true });
  });

  it('never writes `hired` by a close, and refuses an inactive reason or a closed Candidacy', () => {
    expect(closeCheck({ state: 'active', reason: { ...reason, outcome: 'hired' }, note: null })).toEqual({ ok: false, rule: 'hired_needs_offer' });
    expect(closeCheck({ state: 'active', reason: { ...reason, active: false }, note: null })).toEqual({ ok: false, rule: 'reason_inactive' });
    expect(closeCheck({ state: 'closed', reason, note: null })).toEqual({ ok: false, rule: 'candidacy_closed' });
  });

  it('asks for a note when the reason requires one or is `other`', () => {
    expect(closeCheck({ state: 'active', reason: { ...reason, requiresNote: true }, note: ' ' })).toEqual({ ok: false, rule: 'note_required' });
    expect(closeCheck({ state: 'active', reason: { ...reason, code: 'other' }, note: null })).toEqual({ ok: false, rule: 'note_required' });
    expect(closeCheck({ state: 'active', reason: { ...reason, code: 'other' }, note: 'Mudou de cidade' })).toEqual({ ok: true });
  });

  it('reopens a closed Candidacy of a live Opening with a reason, never a hire', () => {
    expect(reopenCheck({ state: 'closed', outcome: 'rejected', openingLive: true, reason: 'Reconsiderado' })).toEqual({ ok: true });
    expect(reopenCheck({ state: 'active', outcome: null, openingLive: true, reason: 'x' })).toEqual({ ok: false, rule: 'candidacy_active' });
    expect(reopenCheck({ state: 'closed', outcome: 'hired', openingLive: true, reason: 'x' })).toEqual({ ok: false, rule: 'hired_cannot_reopen' });
    expect(reopenCheck({ state: 'closed', outcome: 'withdrawn', openingLive: false, reason: 'x' })).toEqual({ ok: false, rule: 'opening_not_live' });
    expect(reopenCheck({ state: 'closed', outcome: 'withdrawn', openingLive: true, reason: '' })).toEqual({ ok: false, rule: 'reason_required' });
  });
});

describe('the identity projection per role', () => {
  it('reveals the identity at once when the Opening hides nothing, else from the chosen stage kind on', () => {
    expect(identityRevealed(null, null)).toBe(true);
    expect(identityRevealed('interview', 'screening')).toBe(false);
    expect(identityRevealed('interview', 'interview')).toBe(true);
    expect(identityRevealed('interview', 'decision')).toBe(true);
    expect(identityRevealed('interview', null)).toBe(false);
  });

  it('shows a recruiter everything', () => {
    expect(Object.values(sightOf('recruiter', { identityRevealed: false })).every(Boolean)).toBe(true);
  });

  it('shows a hiring manager the profile, team notes and the reason, never contacts, the note or Messages', () => {
    expect(sightOf('hiring_manager', { identityRevealed: true })).toEqual({
      name: true, contacts: false, cv: true, profile: true, tags: false, closeReason: true, closeNote: false, teamNotes: true, recruiterNotes: false, messages: false, history: false,
    });
    expect(sightOf('hiring_manager', { identityRevealed: false })).toMatchObject({ name: false, cv: false, profile: true });
  });

  it('shows an interviewer the profile, no reason and team notes only after their own scorecard', () => {
    expect(sightOf('interviewer', { identityRevealed: true })).toMatchObject({ name: true, closeReason: false, teamNotes: false, contacts: false });
    expect(sightOf('interviewer', { identityRevealed: true, scorecardSubmitted: true }).teamNotes).toBe(true);
    expect(sightOf('interviewer', { identityRevealed: false })).toMatchObject({ name: false, cv: false });
  });

  it('lets only recruiters write a recruiters-only note', () => {
    expect(mayWriteNote('recruiter', 'recruiters')).toBe(true);
    expect(mayWriteNote('hiring_manager', 'recruiters')).toBe(false);
    expect(mayWriteNote('interviewer', 'team')).toBe(true);
  });

  it('gives the candidate a simplified status without a reason', () => {
    expect(ownStatus('active', null, 'interview')).toBe('in_process');
    expect(ownStatus('active', null, 'offer')).toBe('offer');
    expect(ownStatus('closed', 'rejected', 'interview')).toBe('closed');
    expect(ownStatus('closed', 'hired', 'offer')).toBe('hired');
  });
});
