/**
 * The pure helpers of the payroll result and statement screens: the order of the matching queue and
 * where it moves after a decision (`app/areas/payroll/results/queue.ts`), and the years of "My
 * statements" (`app/areas/payroll/statements/grouping.ts`).
 */
import { describe, expect, it } from 'vitest';
import { nextInQueue, queueCounts, queueOrder } from '../../app/areas/payroll/results/queue';
import { statementsByYear } from '../../app/areas/payroll/statements/grouping';

const file = (id: string, state: 'proposed' | 'confirmed' | 'quarantined' | 'dismissed', fileName = `${id}.pdf`) => ({ id, state, fileName });

describe('the matching queue', () => {
  it('puts the files that wait for a person first: quarantined, then proposed, then decided, each by name', () => {
    const order = queueOrder([file('c', 'confirmed'), file('b', 'proposed'), file('a', 'proposed'), file('q', 'quarantined'), file('d', 'dismissed')]);
    expect(order.map(match => match.id)).toEqual(['q', 'a', 'b', 'c', 'd']);
  });

  it('moves to the next open file after a decision, back to the first open one at the end, and stays when none is left', () => {
    const queue = [file('q', 'quarantined'), file('a', 'confirmed'), file('b', 'proposed'), file('c', 'proposed')];
    expect(nextInQueue(queue, 'b')).toBe('c');
    expect(nextInQueue(queue, 'a')).toBe('q');
    expect(nextInQueue([file('a', 'confirmed')], 'a')).toBe('a');
    expect(nextInQueue([file('a', 'confirmed')], null)).toBe('a');
    expect(nextInQueue([], null)).toBeNull();
  });

  it('counts the files by state', () => {
    expect(queueCounts([file('q', 'quarantined'), file('a', 'proposed'), file('b', 'proposed')])).toEqual({ quarantined: 1, proposed: 2, confirmed: 0, dismissed: 0 });
  });
});

describe('my statements by year', () => {
  const item = (id: string, periodKey: string, state: 'published' | 'superseded' = 'published', relationshipId = 'r1') => ({
    id, periodKey, year: Number(periodKey.slice(0, 4)), relationshipId, state, publishedAt: `${periodKey}-28T12:00:00Z`,
  });

  it('groups newest year first, newest period first, the standing statement before the one it replaced', () => {
    const years = statementsByYear([item('a', '2025-12'), item('b', '2026-09'), item('c', '2026-10', 'superseded'), item('d', '2026-10')]);
    expect(years.map(year => [year.year, year.items.map(entry => entry.id)])).toEqual([[2026, ['d', 'c', 'b']], [2025, ['a']]]);
  });

  it('narrows to one relationship when the person chose one', () => {
    const years = statementsByYear([item('a', '2026-10', 'published', 'r1'), item('b', '2026-10', 'published', 'r2')], 'r2');
    expect(years).toEqual([{ year: 2026, items: [expect.objectContaining({ id: 'b' })] }]);
  });
});
