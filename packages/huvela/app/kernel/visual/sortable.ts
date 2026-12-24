/**
 * The pure part of `SortableList`: where an item lands when it is dragged or stepped, given items
 * that cannot be moved, and the copy the list speaks. No Vue or Nuxt runtime import.
 *
 * A locked item keeps its index. The other items move among the free positions: dragging or
 * stepping an item past a locked one makes it jump over it, and the locked item never changes
 * place. A locked item itself is never moved.
 */

/** What `SortableList` says to the user; the page supplies it in its locale. */
export interface SortableListCopy {
  /** The list's accessible name. */
  readonly title: string;
  /** Read once by a screen reader when the list takes focus: how to reorder without a pointer. */
  readonly keys: string;
  /** The button that moves an item one place up (or left, in a row). */
  readonly earlier: (name: string) => string;
  /** The button that moves an item one place down (or right, in a row). */
  readonly later: (name: string) => string;
  /** Announced after a move: the item, its new position and the number of items. */
  readonly moved: (name: string, position: number, total: number) => string;
  /** Said of an item that cannot be moved. */
  readonly locked: (name: string) => string;
}

/** Whether a list position may be moved. */
export type LockedTest<T> = (item: T) => boolean;

const unlocked = <T>(list: readonly T[], locked: LockedTest<T>): number[] =>
  list.flatMap((item, index) => (locked(item) ? [] : [index]));

/**
 * The list after moving the item at `from` to `to`, keeping every locked item at its index. A move
 * of a locked item, an index out of range or a move onto the same place gives the list unchanged
 * (a new array in the same order).
 */
export function move<T>(list: readonly T[], from: number, to: number, locked: LockedTest<T>): T[] {
  const result = [...list];
  const item = list[from];
  if (item === undefined || to < 0 || to >= list.length || from === to || locked(item)) return result;
  const free = unlocked(list, locked);
  const fromSlot = free.indexOf(from);
  // Moving forward, the item lands on the last free position at or before `to`; moving back, on the
  // first free position at or after it. A locked target therefore stops the item beside it.
  const toSlot = to > from ? free.filter(index => index <= to).length - 1 : free.filter(index => index < to).length;
  if (fromSlot === toSlot) return result;
  const items: T[] = free.map(index => list[index]!);
  items.splice(fromSlot, 1);
  items.splice(toSlot, 0, item);
  free.forEach((index, slot) => {
    result[index] = items[slot]!;
  });
  return result;
}

/**
 * Where one step back (`-1`) or forward (`1`) takes the item at `index`: the next free position in
 * that direction, or `null` when the item is locked or already first or last among the free ones.
 */
export function stepTarget<T>(list: readonly T[], index: number, step: -1 | 1, locked: LockedTest<T>): number | null {
  const item = list[index];
  if (item === undefined || locked(item)) return null;
  for (let at = index + step; at >= 0 && at < list.length; at += step) {
    const other = list[at];
    if (other !== undefined && !locked(other)) return at;
  }
  return null;
}
