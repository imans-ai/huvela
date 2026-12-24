/**
 * The pure rules of the Inbox's split view and its phone twin: the urgency groups, where the
 * keyboard and the auto-advance go, what the URL may say, and what a bulk approval reports.
 */
import { describe, expect, it } from 'vitest';
import type { DueState } from '../../app/kernel/inbox/forms';
import { bulkSummary, groupByUrgency, nextItem, parseItemParam, parseKindParam, parseTabParam, urgencyOf } from '../../app/kernel/inbox/split';

const TODAY = '2026-11-14';
const item = (id: string, due: DueState, dueOn: string | null) => ({ id, due, dueOn });

describe('the urgency groups', () => {
  const items = [
    item('late', 'overdue', '2026-11-10'),
    item('passed-elsewhere', 'dated', '2026-11-13'),
    item('today', 'dated', TODAY),
    item('tomorrow', 'dated', '2026-11-15'),
    item('sixth', 'dated', '2026-11-20'),
    item('seventh', 'dated', '2026-11-21'),
    item('undated', 'undated', null),
  ];

  it('reads overdue from the owner, then the days left to the due day', () => {
    expect(items.map(entry => urgencyOf(entry, TODAY))).toEqual(['overdue', 'today', 'today', 'this_week', 'this_week', 'later', 'later']);
    expect(urgencyOf(item('year-end', 'dated', '2027-01-02'), '2026-12-28')).toBe('this_week');
  });

  it('groups in the order overdue, today, this week, later, keeping each item\'s place and leaving out empty groups', () => {
    const groups = groupByUrgency([...items].reverse(), TODAY);
    expect(groups.map(group => [group.urgency, group.items.map(entry => entry.id)])).toEqual([
      ['overdue', ['late']],
      ['today', ['today', 'passed-elsewhere']],
      ['this_week', ['sixth', 'tomorrow']],
      ['later', ['undated', 'seventh']],
    ]);
    expect(groupByUrgency([item('a', 'undated', null)], TODAY).map(group => group.urgency)).toEqual(['later']);
    expect(groupByUrgency([], TODAY)).toEqual([]);
  });
});

describe('moving through the list', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  it('takes j to the next item and k to the one before, stopping at the ends', () => {
    expect(nextItem(list, 'a', 'j')).toBe('b');
    expect(nextItem(list, 'c', 'j')).toBe('c');
    expect(nextItem(list, 'b', 'k')).toBe('a');
    expect(nextItem(list, 'a', 'k')).toBe('a');
  });

  it('starts at the first item with j and the last with k when nothing is chosen, or the chosen one left', () => {
    expect(nextItem(list, null, 'j')).toBe('a');
    expect(nextItem(list, null, 'k')).toBe('c');
    expect(nextItem(list, 'gone', 'j')).toBe('a');
    expect(nextItem([], null, 'j')).toBeNull();
  });

  it('advances after a decision to the item after, else the one before, else nothing', () => {
    expect(nextItem(list, 'a', 'advance')).toBe('b');
    expect(nextItem(list, 'c', 'advance')).toBe('b');
    expect(nextItem([{ id: 'a' }], 'a', 'advance')).toBeNull();
    expect(nextItem(list, null, 'advance')).toBe('a');
  });
});

describe('the state the URL carries', () => {
  it('reads an item id, a kind and a tab, and ignores what is not one', () => {
    expect(parseItemParam('approval:0193-ab')).toBe('approval:0193-ab');
    expect(parseItemParam(['agenda.due_items:x1', 'other'])).toBe('agenda.due_items:x1');
    expect(parseItemParam('<script>')).toBeNull();
    expect(parseItemParam(undefined)).toBeNull();
    expect(parseKindParam('task')).toBe('task');
    expect(parseKindParam('notification')).toBeNull();
    expect(parseTabParam('history')).toBe('history');
    expect(parseTabParam('anything')).toBe('pending');
  });
});

describe('a bulk approval', () => {
  it('counts what was approved and keeps the refused with their reasons', () => {
    expect(bulkSummary([
      { id: 'a', ok: true },
      { id: 'b', ok: false, reason: 'Someone else changed this record' },
      { id: 'c', ok: true },
    ])).toEqual({ approved: 2, refused: [{ id: 'b', reason: 'Someone else changed this record' }] });
    expect(bulkSummary([])).toEqual({ approved: 0, refused: [] });
  });
});
