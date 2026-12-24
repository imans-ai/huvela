/**
 * The pure part of `SortableList` (`app/kernel/visual/sortable.ts`): where a dragged or stepped
 * item lands when some items cannot be moved.
 */
import { describe, expect, it } from 'vitest';
import { move, stepTarget } from '../../app/kernel/visual/sortable';

const LOCKED = new Set(['L', 'M']);
const locked = (item: string) => LOCKED.has(item);
const none = () => false;

describe('move', () => {
  it('moves an item forward and back like a plain list when nothing is locked', () => {
    expect(move(['a', 'b', 'c', 'd'], 0, 2, none)).toEqual(['b', 'c', 'a', 'd']);
    expect(move(['a', 'b', 'c', 'd'], 3, 1, none)).toEqual(['a', 'd', 'b', 'c']);
  });

  it('never moves a locked item', () => {
    expect(move(['a', 'L', 'b'], 1, 0, locked)).toEqual(['a', 'L', 'b']);
    expect(move(['a', 'L', 'b'], 1, 2, locked)).toEqual(['a', 'L', 'b']);
  });

  it('lets an item jump over a locked one, which keeps its index', () => {
    expect(move(['a', 'b', 'L', 'c'], 1, 3, locked)).toEqual(['a', 'c', 'L', 'b']);
    expect(move(['a', 'L', 'b'], 2, 0, locked)).toEqual(['b', 'L', 'a']);
    expect(move(['L', 'a', 'b', 'M', 'c'], 4, 1, locked)).toEqual(['L', 'c', 'a', 'M', 'b']);
  });

  it('stops beside a locked target instead of taking its place', () => {
    expect(move(['a', 'b', 'L', 'c'], 1, 2, locked)).toEqual(['a', 'b', 'L', 'c']);
    expect(move(['a', 'b', 'L', 'c'], 0, 2, locked)).toEqual(['b', 'a', 'L', 'c']);
    expect(move(['a', 'L', 'b', 'c'], 3, 1, locked)).toEqual(['a', 'L', 'c', 'b']);
  });

  it('keeps the order for a move onto itself or out of range, always in a new array', () => {
    const list = ['a', 'b'];
    for (const [from, to] of [[0, 0], [-1, 0], [0, 2], [5, 1]] as const) {
      const result = move(list, from, to, none);
      expect(result).toEqual(['a', 'b']);
      expect(result).not.toBe(list);
    }
  });

  it('keeps every item exactly once', () => {
    const list = ['a', 'L', 'b', 'c', 'M', 'd'];
    for (let from = 0; from < list.length; from += 1) {
      for (let to = 0; to < list.length; to += 1) {
        const result = move(list, from, to, locked);
        expect([...result].sort()).toEqual([...list].sort());
        expect(result[1]).toBe('L');
        expect(result[4]).toBe('M');
      }
    }
  });
});

describe('stepTarget', () => {
  it('gives the neighbouring free position, skipping locked ones', () => {
    expect(stepTarget(['a', 'b', 'c'], 1, -1, none)).toBe(0);
    expect(stepTarget(['a', 'b', 'c'], 1, 1, none)).toBe(2);
    expect(stepTarget(['a', 'L', 'b'], 0, 1, locked)).toBe(2);
    expect(stepTarget(['a', 'L', 'b'], 2, -1, locked)).toBe(0);
  });

  it('gives nothing past the ends, for a locked item or when only locked items lie ahead', () => {
    expect(stepTarget(['a', 'b'], 0, -1, none)).toBeNull();
    expect(stepTarget(['a', 'b'], 1, 1, none)).toBeNull();
    expect(stepTarget(['a', 'L'], 1, -1, locked)).toBeNull();
    expect(stepTarget(['a', 'b', 'L'], 1, 1, locked)).toBeNull();
    expect(stepTarget(['a'], 3, 1, none)).toBeNull();
  });

  it('steps with move to swap the item with its free neighbour', () => {
    const list = ['a', 'L', 'b', 'c'];
    const target = stepTarget(list, 0, 1, locked)!;
    expect(move(list, 0, target, locked)).toEqual(['b', 'L', 'a', 'c']);
  });
});
