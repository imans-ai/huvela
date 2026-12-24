/**
 * The Payroll Run lifecycle (ADR 0052) and the canonical JSON whose hash fixes an Input Set's and a
 * package's identity: pure.
 */
import { describe, expect, it } from 'vitest';
import { EXCLUDING_ACTS, RUN_STATES, canMove, canonicalJson, closeBlockers, holdsFrozenSet, isOpenForInputs } from './lifecycle';

describe('the run lifecycle', () => {
  it('moves open → in_review → approved → handed_off → result_received → result_accepted → closed', () => {
    const path = ['open', 'in_review', 'approved', 'handed_off', 'result_received', 'result_accepted', 'closed'] as const;
    for (let index = 1; index < path.length; index += 1) expect(canMove(path[index - 1]!, path[index]!), `${path[index - 1]} → ${path[index]}`).toBe(true);
  });

  it('goes back to open from review (rejected, returned) and from a refused package, never from a result', () => {
    expect(canMove('in_review', 'open')).toBe(true);
    expect(canMove('approved', 'open')).toBe(true);
    expect(canMove('handed_off', 'open')).toBe(true);
    expect(canMove('result_received', 'open')).toBe(false);
    expect(canMove('open', 'approved')).toBe(false);
  });

  it('cancels only before the hand-off, and nothing leaves closed or cancelled', () => {
    expect(['open', 'in_review', 'approved'].every(state => canMove(state as never, 'cancelled'))).toBe(true);
    expect(canMove('handed_off', 'cancelled')).toBe(false);
    for (const state of RUN_STATES) {
      expect(canMove('closed', state)).toBe(false);
      expect(canMove('cancelled', state)).toBe(false);
    }
  });

  it('takes inputs only while open, and holds a frozen set from approval on', () => {
    expect(RUN_STATES.filter(isOpenForInputs)).toEqual(['open']);
    expect(RUN_STATES.filter(holdsFrozenSet)).toEqual(['approved', 'handed_off', 'result_received', 'result_accepted', 'closed']);
  });

  it('closes only with the result accepted and publication and payment complete or waived ("closed" never means paid)', () => {
    expect(closeBlockers({ state: 'handed_off', publication: 'not_started', payment: 'unknown' })).toEqual(['result_not_accepted', 'publication_incomplete', 'payment_unconfirmed']);
    expect(closeBlockers({ state: 'result_accepted', publication: 'waived', payment: 'partial' })).toEqual(['payment_unconfirmed']);
    expect(closeBlockers({ state: 'result_accepted', publication: 'complete', payment: 'waived' })).toEqual([]);
  });

  it('counts adding or removing entries, waiving and submitting as preparing; opening and refreshing do not', () => {
    expect(EXCLUDING_ACTS).toEqual(['entry_added', 'entry_removed', 'finding_waived', 'submitted']);
  });
});

describe('the canonical JSON every content hash is taken of', () => {
  it('ignores the order of keys, never the order of a list', () => {
    expect(canonicalJson({ b: 1, a: { d: [2, 1], c: null } })).toBe('{"a":{"c":null,"d":[2,1]},"b":1}');
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
    expect(canonicalJson([1, 2])).not.toBe(canonicalJson([2, 1]));
  });
});
