import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { canEdit, canWithdraw, carriedSegments, isStale, lapsedRefusal, revisionRefusal, stateAfterResolution, submissionRefusal } from './adjustment';

const d = (text: string) => LocalDate.parse(text);
const basis = [
  { from: d('2026-03-01'), rowId: 'a', amount: '3000.00' },
  { from: d('2026-07-01'), rowId: 'b', amount: '3300.00' },
];

describe('the states', () => {
  it('lets rows change while nobody decides, and a withdrawal until it applies', () => {
    expect([canEdit('draft'), canEdit('previewed'), canEdit('pending'), canEdit('applied')]).toEqual([true, true, false, false]);
    expect([canWithdraw('pending'), canWithdraw('applied'), canWithdraw('withdrawn')]).toEqual([true, false, false]);
  });

  it('submits a previewed adjustment with nothing left for review and something to apply', () => {
    expect(submissionRefusal('draft', [{ state: 'resolved' }])).toBe('not_previewed');
    expect(submissionRefusal('previewed', [{ state: 'resolved' }, { state: 'needs_review' }])).toBe('rows_need_review');
    expect(submissionRefusal('previewed', [{ state: 'excluded' }])).toBe('nothing_to_apply');
    expect(submissionRefusal('previewed', [{ state: 'resolved' }, { state: 'excluded' }])).toBeNull();
  });

  it('applies on approval, returns to draft on a return and withdraws otherwise', () => {
    expect(['approved', 'returned', 'rejected', 'expired', 'cancelled'].map(state => stateAfterResolution(state as never))).toEqual(['apply', 'draft', 'withdrawn', 'withdrawn', 'withdrawn']);
  });
});

describe('a row', () => {
  it('is stale when any interval it was planned on changed', () => {
    expect(isStale(basis, basis)).toBe(false);
    expect(isStale(basis, [basis[0]!])).toBe(true);
    expect(isStale(basis, [basis[0]!, { ...basis[1]!, amount: '3400.00' }])).toBe(true);
  });

  it('carries a revised increase into every later interval', () => {
    expect(carriedSegments(basis, '3120.00', 'BRL')).toEqual([{ from: '2026-07-01', rowId: 'b', oldAmount: '3300.00', newAmount: '3420.00' }]);
    expect(carriedSegments([], '3120.00', 'BRL')).toEqual([]);
  });

  it('is revised with a note, to an amount never below the base pay, and never included against the agreement', () => {
    const input = { rowReason: null, rowState: 'needs_review' as const, state: 'resolved' as const, proposedAmount: '3100.00', amountOnEffectDate: '3000.00', currency: 'BRL', note: 'Nota' };
    expect(revisionRefusal(input)).toBeNull();
    expect(revisionRefusal({ ...input, note: '' })).toBe('note_required');
    expect(revisionRefusal({ ...input, proposedAmount: '2999.99' })).toBe('below_current');
    expect(revisionRefusal({ ...input, proposedAmount: null })).toBe('amount_required');
    expect(revisionRefusal({ ...input, proposedAmount: 'x' })).toBe('amount_invalid');
    expect(revisionRefusal({ ...input, rowState: 'excluded', rowReason: 'not_covered' })).toBe('not_covered');
    expect(revisionRefusal({ ...input, state: 'excluded', proposedAmount: null })).toBeNull();
  });
});

describe('a lapsed clause decision', () => {
  it('needs a first day on or after the lapse, or a review date', () => {
    const lapsedOn = d('2026-06-01');
    expect(lapsedRefusal({ decision: 'stop_from', from: null, reviewOn: null, lapsedOn })).toBe('from_required');
    expect(lapsedRefusal({ decision: 'continue_as_policy', from: d('2026-05-31'), reviewOn: null, lapsedOn })).toBe('from_before_lapse');
    expect(lapsedRefusal({ decision: 'continue_as_policy', from: lapsedOn, reviewOn: null, lapsedOn })).toBeNull();
    expect(lapsedRefusal({ decision: 'provisional_pending_successor', from: null, reviewOn: null, lapsedOn })).toBe('review_required');
    expect(lapsedRefusal({ decision: 'provisional_pending_successor', from: null, reviewOn: d('2026-12-01'), lapsedOn })).toBeNull();
  });
});
