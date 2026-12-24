import { describe, expect, it } from 'vitest';
import { type HistoryKey, compareHistory, decodeHistoryCursor, encodeHistoryCursor, historyPageOf } from './history';
import { urgencyOf } from './urgency';

const TODAY = '2026-11-14';

describe('the urgency of an item', () => {
  it('takes the owner\'s overdue flag first, then the days left to its due day', () => {
    expect(urgencyOf({ due: 'overdue', dueOn: '2026-11-20' }, TODAY)).toBe('overdue');
    expect(urgencyOf({ due: 'dated', dueOn: TODAY }, TODAY)).toBe('today');
    expect(urgencyOf({ due: 'dated', dueOn: '2026-11-13' }, TODAY)).toBe('today');
    expect(urgencyOf({ due: 'dated', dueOn: '2026-11-15' }, TODAY)).toBe('this_week');
    expect(urgencyOf({ due: 'dated', dueOn: '2026-11-20' }, TODAY)).toBe('this_week');
    expect(urgencyOf({ due: 'dated', dueOn: '2026-11-21' }, TODAY)).toBe('later');
    expect(urgencyOf({ due: 'undated', dueOn: null }, TODAY)).toBe('later');
  });

  it('counts days across a month and a year end', () => {
    expect(urgencyOf({ due: 'dated', dueOn: '2027-01-02' }, '2026-12-28')).toBe('this_week');
    expect(urgencyOf({ due: 'dated', dueOn: '2027-01-04' }, '2026-12-28')).toBe('later');
  });
});

const decided = (id: string, decidedAt: string) => ({ id, decidedAt });

describe('the history order and paging', () => {
  const items = [
    decided('approval:b', '2026-11-10T10:00:00.000Z'),
    decided('task:a', '2026-11-12T08:00:00.000Z'),
    decided('approval:a', '2026-11-10T10:00:00.000Z'),
    decided('acceptance:z', '2026-11-01T09:00:00.000Z'),
  ];

  it('puts the newest first, then the greater id', () => {
    expect(historyPageOf(items, { after: null, limit: 10 }).items.map(item => item.id)).toEqual(['task:a', 'approval:b', 'approval:a', 'acceptance:z']);
    expect(compareHistory(['2026-11-10T10:00:00.000Z', 'x'], ['2026-11-10T10:00:00.000Z', 'x'])).toBe(0);
  });

  it('walks every item once, page after page, through ties of the same instant', () => {
    const walked: string[] = [];
    let after: HistoryKey | null = null;
    for (let guard = 0; guard < 10; guard += 1) {
      const page = historyPageOf(items, { after, limit: 1 });
      walked.push(...page.items.map(item => item.id));
      if (!page.next) break;
      after = decodeHistoryCursor(page.next);
    }
    expect(walked).toEqual(['task:a', 'approval:b', 'approval:a', 'acceptance:z']);
  });

  it('reads back only the cursors it wrote', () => {
    expect(decodeHistoryCursor(encodeHistoryCursor(items[0]!))).toEqual(['2026-11-10T10:00:00.000Z', 'approval:b']);
    expect(decodeHistoryCursor('not-a-cursor')).toBeNull();
    expect(decodeHistoryCursor(Buffer.from('[1,2]').toString('base64url'))).toBeNull();
  });
});
