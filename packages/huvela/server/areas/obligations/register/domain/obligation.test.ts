import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { attemptProblem, canMarkNotApplicable, canWaive, daysLate, meetsCompletion, reconcile, stateAfterAttempt, urgencyOf } from './obligation';

const d = (text: string) => LocalDate.parse(text);

describe('evidence levels', () => {
  it('completes an obligation only with the evidence its definition asks for', () => {
    const claimed = { level: 'claimed', paymentProof: false } as const;
    const document = { level: 'document', paymentProof: false } as const;
    const receipt = { level: 'receipt', paymentProof: false } as const;
    const payment = { level: 'document', paymentProof: true } as const;
    expect([claimed, document, receipt].map(item => meetsCompletion('none', item))).toEqual([true, true, true]);
    expect([claimed, document, receipt].map(item => meetsCompletion('document', item))).toEqual([false, true, true]);
    expect([claimed, document, receipt, payment].map(item => meetsCompletion('receipt', item))).toEqual([false, false, true, false]);
    expect([claimed, document, receipt, payment].map(item => meetsCompletion('payment', item))).toEqual([false, false, false, true]);
  });

  it('leaves a delivery whose evidence falls short delivered, never fulfilled: no receipt is weaker than a receipt', () => {
    expect(stateAfterAttempt('receipt', { level: 'claimed', paymentProof: false })).toBe('delivered');
    expect(stateAfterAttempt('receipt', { level: 'document', paymentProof: false })).toBe('delivered');
    expect(stateAfterAttempt('receipt', { level: 'receipt', paymentProof: false })).toBe('fulfilled');
  });

  it('asks for the proof each level names', () => {
    expect(attemptProblem({ level: 'claimed', paymentProof: false, documentId: null, receipt: null })).toBeNull();
    expect(attemptProblem({ level: 'document', paymentProof: false, documentId: null, receipt: null })).toBe('evidence_required');
    expect(attemptProblem({ level: 'receipt', paymentProof: false, documentId: null, receipt: null })).toBe('receipt_required');
    expect(attemptProblem({ level: 'receipt', paymentProof: false, documentId: null, receipt: '1.2.3' })).toBeNull();
    expect(attemptProblem({ level: 'claimed', paymentProof: true, documentId: null, receipt: null })).toBe('payment_needs_document');
  });
});

describe('urgency and lateness', () => {
  const due = d('2026-11-20');
  it('is computed from today, the due date and the lead time', () => {
    expect(urgencyOf({ state: 'open', due, leadDays: 5, today: d('2026-11-10') })).toBe('upcoming');
    expect(urgencyOf({ state: 'open', due, leadDays: 5, today: d('2026-11-15') })).toBe('due_soon');
    expect(urgencyOf({ state: 'open', due, leadDays: 5, today: due })).toBe('due_today');
    expect(urgencyOf({ state: 'open', due, leadDays: 5, today: d('2026-11-21') })).toBe('overdue');
    // Evidence still missing after the due date is overdue; a closed one is closed.
    expect(urgencyOf({ state: 'delivered', due, leadDays: 5, today: d('2026-11-21') })).toBe('overdue');
    expect(urgencyOf({ state: 'fulfilled', due, leadDays: 5, today: d('2026-11-21') })).toBe('closed');
    expect(urgencyOf({ state: 'waived', due, leadDays: 5, today: d('2026-11-21') })).toBe('closed');
  });

  it('counts the calendar days late at delivery, and none when on time', () => {
    expect(daysLate(due, d('2026-11-19'))).toBe(0);
    expect(daysLate(due, due)).toBe(0);
    expect(daysLate(due, d('2026-11-23'))).toBe(3);
  });

  it('lets a person mark not applicable only before delivery, and waive only what is waivable and live', () => {
    expect(['open', 'returned', 'delivered', 'fulfilled'].map(state => canMarkNotApplicable(state as never))).toEqual([true, true, false, false]);
    expect(canWaive('open', false)).toBe(false);
    expect(canWaive('delivered', true)).toBe(true);
    expect(canWaive('fulfilled', true)).toBe(false);
  });
});

describe('reconciliation keys', () => {
  it('opens what is expected and not held, keeps what is held, and is idempotent', () => {
    const expected = [{ key: 'br.admission_filing:admission:r1' }, { key: 'br.fgts_termination:termination:r1' }];
    const first = reconcile(expected, []);
    expect(first.open.map(item => item.key)).toEqual(['br.admission_filing:admission:r1', 'br.fgts_termination:termination:r1']);
    const again = reconcile(expected, expected.map(item => ({ key: item.key, state: 'open' as const })));
    expect(again).toMatchObject({ open: [], cancel: [], decide: [] });
    expect(again.keep).toHaveLength(2);
  });

  it('cancels what is no longer expected while open, and asks for a decision once delivered', () => {
    const plan = reconcile([], [
      { key: 'a', state: 'open' },
      { key: 'b', state: 'returned' },
      { key: 'c', state: 'delivered' },
      { key: 'd', state: 'fulfilled' },
      { key: 'e', state: 'waived' },
      { key: 'f', state: 'cancelled' },
    ]);
    expect(plan.cancel).toEqual(['a', 'b']);
    expect(plan.decide).toEqual(['c', 'd']);
    expect(plan.open).toEqual([]);
  });

  it('opens again an occurrence expected again after it was cancelled, and never reopens what a person closed', () => {
    const plan = reconcile([{ key: 'a' }, { key: 'b' }], [{ key: 'a', state: 'cancelled' }, { key: 'b', state: 'not_applicable' }]);
    expect(plan.open.map(item => item.key)).toEqual(['a']);
    expect(plan.keep.map(item => item.key)).toEqual(['b']);
  });
});
