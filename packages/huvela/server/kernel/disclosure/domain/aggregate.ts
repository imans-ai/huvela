import { fixedUnknowns } from './exactness';
import { membershipDifference } from './membership';
import { type MinimumSources, minimumOf } from './minimum';

export const MEMBERSHIP_CHANGE_BOUND = 20;

export interface Contribution {
  readonly person: string;
  readonly amount: number;
}

export type AggregateReason = 'below_minimum' | 'dominance' | 'membership_change' | 'complementary';

export const dominates = (amounts: readonly number[]): boolean => {
  const sorted = amounts.map(amount => Math.abs(amount)).sort((a, b) => b - a);
  const total = sorted.reduce((sum, amount) => sum + amount, 0);
  const first = sorted[0] ?? 0;
  return first > total * 0.5 || first + (sorted[1] ?? 0) > total * 0.75;
};

export const smallMembershipChange = (previous: readonly string[], current: readonly string[]): boolean => {
  const size = new Set(current).size;
  const difference = membershipDifference(previous, current);
  return size < MEMBERSHIP_CHANGE_BOUND && difference > 0 && difference < 5;
};

interface AggregateCandidate {
  readonly key: string;
  readonly members: readonly string[];
  readonly contributions?: readonly Contribution[] | undefined;
  readonly previous?: readonly string[] | undefined;
}

export interface AggregateFamily {
  readonly parent: string;
  readonly children: readonly string[];
  /** Another allowed evaluation already gives the total (for example unbroken turnover). */
  readonly knownParent?: boolean;
}

/** Joint decisions for analytics. A Person may contribute rows to several children; families
 * describe additive components, not partitions of distinct Persons. */
export function aggregateDecisions(input: {
  readonly minimum: MinimumSources;
  readonly cells: readonly AggregateCandidate[];
  readonly families?: readonly AggregateFamily[];
  readonly seed?: ReadonlyMap<string, AggregateReason> | undefined;
}): ReadonlyMap<string, AggregateReason> {
  const minimum = minimumOf(input.minimum);
  const hidden = new Map<string, AggregateReason>(input.seed);
  const members = new Map(input.cells.map(cell => [cell.key, new Set(cell.members)]));
  for (const cell of input.cells) {
    if (members.get(cell.key)!.size < minimum) hidden.set(cell.key, 'below_minimum');
    else if (cell.contributions) {
      const amounts = new Map<string, number>();
      for (const { person, amount } of cell.contributions) amounts.set(person, (amounts.get(person) ?? 0) + Math.abs(amount));
      if (dominates([...amounts.values()])) hidden.set(cell.key, 'dominance');
    }
    if (!hidden.has(cell.key) && cell.previous && smallMembershipChange(cell.previous, cell.members)) hidden.set(cell.key, 'membership_change');
  }

  const families = input.families ?? [];
  const smallest = (keys: readonly string[]) => keys.filter(key => !hidden.has(key))
    .sort((a, b) => members.get(a)!.size - members.get(b)!.size || a.localeCompare(b))[0];
  for (;;) {
    let changed = false;
    for (const { parent, children, knownParent } of families) {
      const keys = knownParent ? children : [parent, ...children];
      const withheld = keys.filter(key => hidden.has(key));
      const mass = new Set(children.filter(key => hidden.has(key)).flatMap(key => [...members.get(key)!])).size;
      if (withheld.length !== 1 && ((!knownParent && hidden.has(parent)) || withheld.length === 0 || mass >= minimum)) continue;
      const victim = smallest(children) ?? (knownParent ? undefined : smallest([parent]));
      if (victim !== undefined) {
        hidden.set(victim, 'complementary');
        changed = true;
      }
    }
    if (changed) continue;
    const unknown = [...hidden.keys()];
    if (unknown.length === 0 || families.length === 0) return hidden;
    const equations = families.map(({ parent, children, knownParent }) => unknown.map(key => key === parent && !knownParent ? 1 : children.includes(key) ? -1 : 0));
    const fixed = fixedUnknowns(equations, unknown.length);
    const victim = fixed.length > 0 ? smallest(families.flatMap(({ parent, children }) => [parent, ...children])) : undefined;
    if (victim === undefined) return hidden;
    hidden.set(victim, 'complementary');
  }
}
