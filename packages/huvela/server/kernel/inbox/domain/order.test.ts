import { describe, expect, it } from 'vitest';
import { type Orderable, type SortKey, decodeCursor, dueStateOf, encodeCursor, ordered, pageOf, positionOf, sortKeyOf } from './order';

const item = (kind: Orderable['kind'], id: string, due: Orderable['due'], dueOn: string | null, since: string | null): Orderable =>
  ({ kind, id, due, dueOn, since });

const ITEMS: readonly Orderable[] = [
  item('acceptance', 'a1', 'undated', null, '2026-11-01T10:00:00.000Z'),
  item('task', 't1', 'dated', '2026-11-20', null),
  item('approval', 'p1', 'dated', '2026-11-20', '2026-11-10T09:00:00.000Z'),
  item('task', 't2', 'overdue', '2026-11-12', null),
  item('approval', 'p2', 'overdue', '2026-11-13', '2026-11-02T09:00:00.000Z'),
  item('approval', 'p3', 'undated', null, '2026-10-30T09:00:00.000Z'),
  item('task', 't3', 'undated', null, null),
  item('task', 't0', 'dated', '2026-11-20', null),
];

const ids = (items: readonly Orderable[]) => items.map(entry => entry.id);

describe('the due state', () => {
  it('takes the owner\'s overdue flag first, then whether there is a due day', () => {
    expect(dueStateOf({ dueOn: '2026-11-01', overdue: true })).toBe('overdue');
    expect(dueStateOf({ dueOn: '2026-11-30', overdue: false })).toBe('dated');
    expect(dueStateOf({ dueOn: null, overdue: false })).toBe('undated');
  });
});

describe('the Inbox order', () => {
  it('puts overdue first, then dated, then undated; soonest day, then oldest, then kind and id', () => {
    expect(ids(ordered(ITEMS))).toEqual(['t2', 'p2', 'p1', 't0', 't1', 'p3', 'a1', 't3']);
  });

  it('is total: the same items in any input order give the same list', () => {
    expect(ids(ordered([...ITEMS].reverse()))).toEqual(ids(ordered(ITEMS)));
  });
});

describe('keyset paging', () => {
  it('walks every item once, page after page', () => {
    const seen: string[] = [];
    let after: SortKey | null = null;
    for (let guard = 0; guard < 10; guard += 1) {
      const page = pageOf(ITEMS, { after, limit: 3 });
      seen.push(...ids(page.items));
      if (!page.next) break;
      after = decodeCursor(page.next);
      expect(after).not.toBeNull();
    }
    expect(seen).toEqual(ids(ordered(ITEMS)));
  });

  it('continues after the cursor\'s item even when items before it are gone', () => {
    const first = pageOf(ITEMS, { after: null, limit: 3 });
    const rest = ITEMS.filter(entry => entry.id !== 't2' && entry.id !== 'p1');
    const second = pageOf(rest, { after: decodeCursor(first.next!), limit: 3 });
    expect(ids(second.items)).toEqual(['t0', 't1', 'p3']);
  });

  it('says there is no next page on the last one', () => {
    expect(pageOf(ITEMS, { after: null, limit: ITEMS.length }).next).toBeNull();
    expect(pageOf([], { after: null, limit: 5 })).toEqual({ items: [], next: null });
  });

  it('reads back only cursors it wrote', () => {
    const cursor = encodeCursor(ITEMS[0]!);
    expect(decodeCursor(cursor)).toEqual([2, '9999-12-31', '2026-11-01T10:00:00.000Z', 2, 'a1']);
    expect(decodeCursor('not a cursor')).toBeNull();
    expect(decodeCursor(Buffer.from('[1,2]').toString('base64url'))).toBeNull();
    expect(decodeCursor(Buffer.from('{"a":1}').toString('base64url'))).toBeNull();
    expect(decodeCursor(Buffer.from('[0,"x","y","1","z"]').toString('base64url'))).toBeNull();
  });
});

describe('a source\'s position', () => {
  it('names the due state, due day and start of the item a page continues after', () => {
    expect(positionOf(sortKeyOf(item('work', 'w1', 'overdue', '2026-11-10', null)))).toEqual({ due: 'overdue', dueOn: '2026-11-10', since: null });
    expect(positionOf(sortKeyOf(item('acknowledgement', 'k1', 'undated', null, '2026-11-01T10:00:00.000Z')))).toEqual({ due: 'undated', dueOn: null, since: '2026-11-01T10:00:00.000Z' });
  });

  it('puts an area\'s work and acknowledgements after the built kinds on the same day and start', () => {
    const same = [item('acknowledgement', 'k', 'dated', '2026-11-20', null), item('work', 'w', 'dated', '2026-11-20', null), item('task', 't', 'dated', '2026-11-20', null)];
    expect(ids(ordered(same))).toEqual(['t', 'w', 'k']);
  });
});
