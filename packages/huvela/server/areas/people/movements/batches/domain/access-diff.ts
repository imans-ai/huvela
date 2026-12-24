/**
 * The access diff of a change of units: which Grants limited to units start or stop reaching which
 * relationships when people change unit, or units move or close. Pure.
 *
 * A Grant limited to units reaches a relationship whose unit is one of them or sits under one of
 * them (ADR 0008); a Grant without units reaches by Legal Entity only, so a change of units never
 * changes what it reaches and it is left out. A Grant on a unit that closes reaches nobody after the
 * date: it is reported with a proposal to re-point it, which the administrator carries out in the
 * access screens (the plan never changes a Grant).
 */
import type { Id } from '../../../../../kernel/ids';

/** A Grant as the diff needs it. */
export interface GrantScope {
  readonly id: Id;
  readonly userName: string | null;
  readonly profileLabelKey: string | null;
  readonly profileName: string | null;
  /** `null`: every Legal Entity. */
  readonly legalEntityIds: readonly Id[] | null;
  /** `null`: every unit (not affected by a change of units). */
  readonly unitIds: readonly Id[] | null;
}

/** Where a relationship sits on one side of the change. */
export interface Placed {
  readonly unitId: Id | null;
  readonly legalEntityId: Id;
}

/** One side of the change: each unit's parent (open units only) and where each relationship sits. */
export interface Side {
  readonly parents: ReadonlyMap<Id, Id | null>;
  readonly placement: ReadonlyMap<Id, Placed>;
}

export interface GrantChange {
  readonly grantId: Id;
  readonly userName: string | null;
  readonly profileLabelKey: string | null;
  readonly profileName: string | null;
  readonly gained: readonly Id[];
  readonly lost: readonly Id[];
}

export interface ClosingUnitGrant {
  readonly grantId: Id;
  readonly userName: string | null;
  readonly profileLabelKey: string | null;
  readonly profileName: string | null;
  readonly closingUnitIds: readonly Id[];
  /** The unit the Grant could be re-pointed to: where most of the closing unit's people go, else its parent. */
  readonly proposedUnitId: Id | null;
}

export interface AccessDiff {
  readonly changes: readonly GrantChange[];
  readonly closingUnitGrants: readonly ClosingUnitGrant[];
}

/** The unit and its ancestors on one side, nearest first; a cycle is cut where it repeats. */
export function ancestry(unitId: Id, parents: ReadonlyMap<Id, Id | null>): Id[] {
  const out: Id[] = [];
  let current: Id | null | undefined = unitId;
  while (current && !out.includes(current)) {
    out.push(current);
    current = parents.get(current) ?? null;
  }
  return out;
}

/** Whether a Grant reaches a relationship placed so, on one side. */
export function reaches(grant: GrantScope, placed: Placed, parents: ReadonlyMap<Id, Id | null>): boolean {
  if (grant.legalEntityIds !== null && !grant.legalEntityIds.includes(placed.legalEntityId)) return false;
  if (grant.unitIds === null) return true;
  if (placed.unitId === null || !parents.has(placed.unitId)) return false;
  const line = ancestry(placed.unitId, parents);
  return grant.unitIds.some(unitId => line.includes(unitId));
}

/**
 * The diff between two sides for the relationships either side places. `destinations` gives, for
 * each closing unit, where its people go (by relationship count), for the re-pointing proposal.
 */
export function accessDiff(input: {
  readonly grants: readonly GrantScope[];
  readonly before: Side;
  readonly after: Side;
  readonly closingUnitIds: readonly Id[];
}): AccessDiff {
  const relationshipIds = [...new Set([...input.before.placement.keys(), ...input.after.placement.keys()])];
  const changes: GrantChange[] = [];
  const closingUnitGrants: ClosingUnitGrant[] = [];
  for (const grant of input.grants) {
    if (grant.unitIds === null) continue;
    const gained: Id[] = [];
    const lost: Id[] = [];
    for (const id of relationshipIds) {
      const was = input.before.placement.get(id);
      const is = input.after.placement.get(id);
      const before = was ? reaches(grant, was, input.before.parents) : false;
      const after = is ? reaches(grant, is, input.after.parents) : false;
      if (after && !before) gained.push(id);
      if (before && !after) lost.push(id);
    }
    const base = { grantId: grant.id, userName: grant.userName, profileLabelKey: grant.profileLabelKey, profileName: grant.profileName };
    if (gained.length > 0 || lost.length > 0) changes.push({ ...base, gained, lost });
    const closing = grant.unitIds.filter(unitId => input.closingUnitIds.includes(unitId));
    if (closing.length > 0) closingUnitGrants.push({ ...base, closingUnitIds: closing, proposedUnitId: proposalFor(closing[0]!, input.before, input.after) });
  }
  return { changes, closingUnitGrants };
}

/** Where a closing unit's people go most, else the unit's parent before the change. */
export function proposalFor(unitId: Id, before: Side, after: Side): Id | null {
  const counts = new Map<Id, number>();
  for (const [id, placed] of before.placement) {
    if (placed.unitId !== unitId) continue;
    const target = after.placement.get(id)?.unitId ?? null;
    if (target && target !== unitId) counts.set(target, (counts.get(target) ?? 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
  return best ? best[0] : before.parents.get(unitId) ?? null;
}
