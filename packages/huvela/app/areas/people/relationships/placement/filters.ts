/**
 * The pure part of the group's people-list filters. No Vue or Nuxt runtime import.
 */

/** A node of `ImansTreeMultiSelect` (structural, so this file needs no App Shell import). */
export interface UnitFilterNode {
  value: string;
  label: string;
  children?: UnitFilterNode[];
}

/** The prefix of a branch's value: a branch is only a way to tick its leaves, never sent itself. */
export const UNIT_BRANCH = 'branch:';

/**
 * The unit tree for `ImansTreeMultiSelect`, whose value holds leaves only. People can sit in a unit
 * that has units below it, so each such unit is a branch whose first leaf is the unit itself
 * (labelled by `own`), followed by its children: ticking the branch picks the unit and every unit
 * below it, and the server matches each picked unit and the units below it.
 */
export function unitFilterTree(
  units: readonly { readonly id: string; readonly parentId: string | null; readonly name: string }[],
  own: (name: string) => string,
): UnitFilterNode[] {
  const ids = new Set(units.map(unit => unit.id));
  const byParent = new Map<string | null, { id: string; name: string }[]>();
  for (const unit of units) {
    const parent = unit.parentId !== null && ids.has(unit.parentId) ? unit.parentId : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), unit]);
  }
  const build = (parent: string | null): UnitFilterNode[] => (byParent.get(parent) ?? []).map((unit) => {
    const children = build(unit.id);
    if (children.length === 0) return { value: unit.id, label: unit.name };
    return { value: `${UNIT_BRANCH}${unit.id}`, label: unit.name, children: [{ value: unit.id, label: own(unit.name) }, ...children] };
  });
  return build(null);
}
