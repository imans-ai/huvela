/**
 * Which relationship punches, pure: the one named, else the only one that tracks time today.
 * Refusals are identification only.
 */
import { describe, expect, it } from 'vitest';
import { type PunchCandidate, choosePunchingRelationship } from './relationship';

const candidate = (id: string, over: Partial<PunchCandidate> = {}): PunchCandidate => ({ id, recordState: 'confirmed', inForceToday: true, tracksTime: true, ...over });

describe('choosePunchingRelationship', () => {
  it('takes the only confirmed relationship in force that tracks time', () => {
    expect(choosePunchingRelationship([candidate('a')], undefined)).toEqual({ chosen: candidate('a') });
    expect(choosePunchingRelationship([candidate('a'), candidate('b', { tracksTime: false }), candidate('c', { inForceToday: false })], undefined)).toEqual({ chosen: candidate('a') });
  });

  it('asks which one when two track time today', () => {
    expect(choosePunchingRelationship([candidate('a'), candidate('b')], undefined)).toEqual({ refused: 'choose_relationship' });
  });

  it('falls back to the only confirmed relationship, even if it does not track time today, so the refusal names the real reason', () => {
    expect(choosePunchingRelationship([candidate('a', { tracksTime: false })], undefined)).toEqual({ chosen: candidate('a', { tracksTime: false }) });
    expect(choosePunchingRelationship([candidate('a', { inForceToday: false }), candidate('b', { recordState: 'cancelled' })], undefined)).toEqual({ chosen: candidate('a', { inForceToday: false }) });
  });

  it('refuses when there is nothing to choose or too much', () => {
    expect(choosePunchingRelationship([], undefined)).toEqual({ refused: 'no_relationship' });
    expect(choosePunchingRelationship([candidate('a', { recordState: 'draft' })], undefined)).toEqual({ refused: 'no_relationship' });
    expect(choosePunchingRelationship([candidate('a', { tracksTime: false }), candidate('b', { inForceToday: false })], undefined)).toEqual({ refused: 'choose_relationship' });
  });

  it('takes the one named when it is the person\'s, whatever it says about dates or time tracking', () => {
    const list = [candidate('a'), candidate('b', { inForceToday: false, tracksTime: false })];
    expect(choosePunchingRelationship(list, 'b')).toEqual({ chosen: list[1] });
  });

  it('refuses one that is not the person\'s, a cancelled one and a draft', () => {
    const list = [candidate('a'), candidate('b', { recordState: 'cancelled' }), candidate('c', { recordState: 'draft' })];
    expect(choosePunchingRelationship(list, 'z')).toEqual({ refused: 'not_your_relationship' });
    expect(choosePunchingRelationship(list, 'b')).toEqual({ refused: 'relationship_cancelled' });
    expect(choosePunchingRelationship(list, 'c')).toEqual({ refused: 'relationship_not_confirmed' });
  });
});
