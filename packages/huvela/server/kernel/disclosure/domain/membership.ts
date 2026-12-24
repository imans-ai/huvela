/**
 * The membership-change rule between two releases over populations (ADR 0063 item 3, ADR 0161): a
 * new release whose population differs from an earlier one by at least one and fewer than `minimum`
 * contributors would give those few by subtraction, so it is refused. An identical population, or
 * one that differs by the minimum or more, may be released.
 */

/** The number of contributors in one population and not in the other, both ways. */
export function membershipDifference(previous: Iterable<string>, current: Iterable<string>): number {
  const before = new Set(previous);
  const after = new Set(current);
  let difference = 0;
  for (const member of after) if (!before.has(member)) difference += 1;
  for (const member of before) if (!after.has(member)) difference += 1;
  return difference;
}

/** Whether releasing `current` after `previous` would single out fewer than `minimum` contributors. */
export function revealsSmallChange(previous: Iterable<string>, current: Iterable<string>, minimum: number): boolean {
  const difference = membershipDifference(previous, current);
  return difference > 0 && difference < minimum;
}
