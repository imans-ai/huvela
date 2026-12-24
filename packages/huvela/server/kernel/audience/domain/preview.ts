/**
 * The breakdown of an Audience preview (ADR 0140): how many members fall in each value of one
 * dimension, with every cell under the minimum shown as "fewer than 5" and never as a number. Pure.
 *
 * - A member is counted once in each cell of the relationships that make them a member, so a
 *   Person with relationships in two Legal Entities counts in both, and the cells may add up to
 *   more than the total.
 * - Complementary suppression: when exactly one cell is hidden and the others are shown, the
 *   smallest shown cell is hidden too, so that the hidden one cannot be found by subtracting the
 *   shown cells from the total.
 * - Cells come in the order of their keys, never by size, so the order says nothing of a hidden cell.
 *
 * `disclosure` is the one implementation of suppression, but it has no rule for an addressing
 * preview, so this is the rule the preview applies.
 */

/** Cells with fewer members than this are hidden. */
export const PREVIEW_MINIMUM = 5;

/** The dimensions a preview may be broken down by (Legal Entity, Establishment or unit). */
export const PREVIEW_DIMENSIONS = ['legal_entity', 'establishment', 'unit'] as const;
export type PreviewDimension = (typeof PREVIEW_DIMENSIONS)[number];

/** The key of the cell for members whose fact the people area does not know on the date. */
export const UNKNOWN_CELL = 'unknown';

/** One cell: a value of the dimension (an id, or `unknown`) and its count, or why it is hidden. */
export interface BreakdownCell {
  readonly key: string;
  /** `null` when hidden. */
  readonly count: number | null;
  /** `fewer_than_minimum` under the minimum; `complementary` to protect another hidden cell; `null` when shown. */
  readonly hidden: 'fewer_than_minimum' | 'complementary' | null;
}

/** The cells of the members given, each member with the cell keys of the relationships that make them one. */
export function breakdownCells(members: readonly { readonly personId: string; readonly keys: readonly string[] }[]): BreakdownCell[] {
  const persons = new Map<string, Set<string>>();
  for (const member of members) {
    for (const key of new Set(member.keys)) persons.set(key, (persons.get(key) ?? new Set()).add(member.personId));
  }
  const counts = [...persons.entries()].map(([key, set]) => ({ key, count: set.size })).sort((a, b) => a.key.localeCompare(b.key));
  const small = new Set(counts.filter(cell => cell.count < PREVIEW_MINIMUM).map(cell => cell.key));
  const shown = counts.filter(cell => !small.has(cell.key));
  const complementary = new Set<string>();
  if (small.size === 1 && shown.length > 0) {
    const smallest = [...shown].sort((a, b) => a.count - b.count || a.key.localeCompare(b.key))[0]!;
    complementary.add(smallest.key);
  }
  return counts.map((cell) => {
    if (small.has(cell.key)) return { key: cell.key, count: null, hidden: 'fewer_than_minimum' };
    if (complementary.has(cell.key)) return { key: cell.key, count: null, hidden: 'complementary' };
    return { key: cell.key, count: cell.count, hidden: null };
  });
}
