/**
 * Who sees a goal, and how (ADR 0114). Pure: the table the area's one visibility function
 * (`visibleGoalsWhere`) is built from, and the projection each viewer gets.
 *
 * A viewer stands in some relations to a goal (its readers): the owner of a person goal, the
 * Accountable of a collective goal, the management chain today of either, a Contributor or
 * Reporter, a named viewer, a member of the owning unit or one under it, a Goals Steward whose Grant
 * covers it, a holder of the Grant-only `huvela.goals.confidential` whose Grant covers it, and, for
 * everyone with `huvela.goals.use`, a colleague.
 *
 * | Level | Person goal | Collective goal |
 * | --- | --- | --- |
 * | `organization` | everyone; colleagues in the colleague projection | everyone |
 * | `restricted` | owner, chain, Contributors and Reporters, Stewards | Accountable, chain, Contributors and Reporters, unit members, Stewards |
 * | `confidential` | owner, chain, Contributors and Reporters, named viewers, confidential holders | Accountable, chain, Contributors and Reporters, named viewers, confidential holders |
 *
 * The colleague projection of an `organization`-visible person goal is its definition, Key Result
 * values and progress and its declared status until the cycle reaches `closing`; from then on only
 * the definition. Colleagues never get notes, comments, evidence, assessments or the outcome. A
 * confidential goal is absent for everybody else: from lists, counts, the map and events.
 */
import type { CyclePhase } from '../../cycles/domain/cycle';
import type { OwnerKind, Visibility } from './model';

export const GOAL_READERS = [
  'owner', 'accountable', 'chain', 'involved', 'named_viewer', 'unit_member', 'steward', 'confidential_holder', 'colleague',
] as const;
export type GoalReader = (typeof GOAL_READERS)[number];

/** What a viewer gets of a goal: all of it, the colleague projection, or nothing (it is absent). */
export type GoalView = 'full' | 'colleague' | 'none';

/** What the colleague projection carries in a phase: progress and status, or the definition alone. */
export type ColleagueProjection = 'progress' | 'definition';

type OwnerGroup = 'person' | 'collective';

/** The readers that see a goal in full, per owner group and level. */
export const FULL_AUDIENCE: Readonly<Record<OwnerGroup, Readonly<Record<Visibility, readonly GoalReader[]>>>> = {
  person: {
    organization: ['owner', 'chain', 'involved', 'steward'],
    restricted: ['owner', 'chain', 'involved', 'steward'],
    confidential: ['owner', 'chain', 'involved', 'named_viewer', 'confidential_holder'],
  },
  collective: {
    organization: ['accountable', 'chain', 'involved', 'unit_member', 'steward', 'colleague'],
    restricted: ['accountable', 'chain', 'involved', 'unit_member', 'steward'],
    confidential: ['accountable', 'chain', 'involved', 'named_viewer', 'confidential_holder'],
  },
};

export const ownerGroupOf = (kind: OwnerKind): OwnerGroup => (kind === 'relationship' ? 'person' : 'collective');

/** How a viewer standing in `readers` sees a goal. */
export function viewFor(input: { readonly ownerKind: OwnerKind; readonly visibility: Visibility; readonly readers: readonly GoalReader[] }): GoalView {
  const audience = FULL_AUDIENCE[ownerGroupOf(input.ownerKind)][input.visibility];
  if (input.readers.some(reader => audience.includes(reader))) return 'full';
  if (input.ownerKind === 'relationship' && input.visibility === 'organization' && input.readers.includes('colleague')) return 'colleague';
  return 'none';
}

/** What the colleague projection shows in a phase of the goal's cycle. */
export const colleagueProjection = (phase: CyclePhase): ColleagueProjection => (phase === 'closing' || phase === 'closed' ? 'definition' : 'progress');

/**
 * Who may change a goal's visibility to `to`: the owner of a person goal may always narrow it to
 * `restricted`, and nobody widens it for them; confidential needs the manager, the Accountable or a
 * Steward holding the capability. A collective goal's is set by whoever may edit it.
 */
export function mayChangeVisibility(input: {
  readonly ownerKind: OwnerKind;
  readonly from: Visibility;
  readonly to: Visibility;
  readonly as: 'owner' | 'manager' | 'accountable' | 'unit_head' | 'steward';
  readonly holdsConfidential: boolean;
}): boolean {
  if (input.from === input.to) return true;
  if (input.to === 'confidential') return input.as === 'manager' || input.as === 'accountable' || (input.as === 'steward' && input.holdsConfidential);
  if (input.ownerKind !== 'relationship') return true;
  if (input.to === 'restricted') return true;
  // Widening a person goal (to `organization`) is the owner's choice only.
  return input.as === 'owner';
}
