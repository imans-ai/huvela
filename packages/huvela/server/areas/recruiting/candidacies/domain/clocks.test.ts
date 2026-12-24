import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { bulkCounts, bulkListProblem, MAX_BULK_ITEMS } from './bulk';
import { holdCheck, releaseCheck, stageClock, waitingCheck } from './clocks';

const d = (text: string) => LocalDate.parse(text);
// 2026-03-07 and 2026-03-08 are a Saturday and a Sunday; 2026-03-12 is a holiday in this test.
const closedDays = new Set([d('2026-03-07'), d('2026-03-08'), d('2026-03-12')]);

describe('the stage clock', () => {
  it('counts the business days after the stage was entered, up to today', () => {
    const clock = stageClock({ enteredOn: d('2026-03-02'), today: d('2026-03-13'), expected: 5, closedDays, pauses: [] });
    // 3, 4, 5, 6, 9, 10, 11, 13: eight business days.
    expect(clock).toEqual({ status: 'running', elapsed: 8, expected: 5, overdue: true });
  });

  it('is not overdue on its last expected day, and has no target without expected days', () => {
    expect(stageClock({ enteredOn: d('2026-03-02'), today: d('2026-03-06'), expected: 4, closedDays, pauses: [] }).overdue).toBe(false);
    expect(stageClock({ enteredOn: d('2026-03-02'), today: d('2026-03-30'), expected: null, closedDays, pauses: [] })).toMatchObject({ overdue: false, expected: null });
    expect(stageClock({ enteredOn: d('2026-03-02'), today: d('2026-03-02'), expected: 1, closedDays, pauses: [] }).elapsed).toBe(0);
  });

  it('pauses while a flag is up: a hold from the 4th to the 9th and a waiting flag still up', () => {
    const held = stageClock({ enteredOn: d('2026-03-02'), today: d('2026-03-13'), expected: 5, closedDays, pauses: [{ from: d('2026-03-04'), to: d('2026-03-09') }] });
    // 3 and 4 count; 5, 6, 9 are paused; 10, 11, 13 count.
    expect(held).toEqual({ status: 'running', elapsed: 5, expected: 5, overdue: false });
    const waiting = stageClock({ enteredOn: d('2026-03-02'), today: d('2026-03-13'), expected: 1, closedDays, pauses: [{ from: d('2026-03-03'), to: null }] });
    expect(waiting).toEqual({ status: 'paused', elapsed: 1, expected: 1, overdue: false });
  });

  it('counts a day once when both flags overlap, and nothing for a flag raised and lowered the same day', () => {
    const both = stageClock({
      enteredOn: d('2026-03-02'),
      today: d('2026-03-06'),
      expected: 10,
      closedDays,
      pauses: [{ from: d('2026-03-02'), to: d('2026-03-04') }, { from: d('2026-03-03'), to: d('2026-03-05') }],
    });
    expect(both.elapsed).toBe(1);
    expect(stageClock({ enteredOn: d('2026-03-02'), today: d('2026-03-04'), expected: 10, closedDays, pauses: [{ from: d('2026-03-03'), to: d('2026-03-03') }] }).elapsed).toBe(2);
  });
});

describe('the flags', () => {
  const today = d('2026-03-10');
  it('puts an active Candidacy on hold with a reason and a review date not in the past', () => {
    expect(holdCheck({ state: 'active', onHold: false, reason: 'Aguardando a reabertura do turno', reviewOn: d('2026-03-20'), today })).toEqual({ ok: true });
    expect(holdCheck({ state: 'active', onHold: false, reason: 'x', reviewOn: today, today })).toEqual({ ok: true });
    expect(holdCheck({ state: 'closed', onHold: false, reason: 'x', reviewOn: null, today })).toEqual({ ok: false, rule: 'candidacy_closed' });
    expect(holdCheck({ state: 'active', onHold: true, reason: 'x', reviewOn: null, today })).toEqual({ ok: false, rule: 'already_on_hold' });
    expect(holdCheck({ state: 'active', onHold: false, reason: '  ', reviewOn: null, today })).toEqual({ ok: false, rule: 'hold_reason_required' });
    expect(holdCheck({ state: 'active', onHold: false, reason: 'x'.repeat(501), reviewOn: null, today })).toEqual({ ok: false, rule: 'hold_reason_too_long' });
    expect(holdCheck({ state: 'active', onHold: false, reason: 'x', reviewOn: d('2026-03-09'), today })).toEqual({ ok: false, rule: 'review_date_past' });
  });

  it('releases only a hold, and raises or lowers the waiting flag once', () => {
    expect(releaseCheck({ state: 'active', onHold: true })).toEqual({ ok: true });
    expect(releaseCheck({ state: 'active', onHold: false })).toEqual({ ok: false, rule: 'not_on_hold' });
    expect(releaseCheck({ state: 'closed', onHold: true })).toEqual({ ok: false, rule: 'candidacy_closed' });
    expect(waitingCheck({ state: 'active', waiting: false, to: true })).toEqual({ ok: true });
    expect(waitingCheck({ state: 'active', waiting: true, to: true })).toEqual({ ok: false, rule: 'already_waiting' });
    expect(waitingCheck({ state: 'active', waiting: false, to: false })).toEqual({ ok: false, rule: 'not_waiting' });
    expect(waitingCheck({ state: 'closed', waiting: true, to: false })).toEqual({ ok: false, rule: 'candidacy_closed' });
  });
});

describe('bulk lists', () => {
  it('takes one to 500 distinct Candidacies', () => {
    expect(bulkListProblem([])).toBe('bulk_empty');
    expect(bulkListProblem(['a', 'b'])).toBeNull();
    expect(bulkListProblem(['a', 'a'])).toBe('bulk_duplicate');
    expect(bulkListProblem(Array.from({ length: MAX_BULK_ITEMS + 1 }, (_, index) => String(index)))).toBe('bulk_too_large');
  });

  it('counts what was applied and what was refused', () => {
    const item = (outcome: 'applied' | 'would_apply' | 'refused') => ({ candidacyId: outcome, outcome, code: null, rule: null, warning: null });
    expect(bulkCounts([item('applied'), item('refused'), item('would_apply')])).toEqual({ applied: 2, refused: 1 });
  });
});
