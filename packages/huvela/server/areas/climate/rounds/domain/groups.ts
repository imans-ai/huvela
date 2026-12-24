/**
 * Reporting Groups: the breakdown under each `unit_top` unit, decided from admitted counts when a
 * Round opens, which reveals nothing about answers. Pure.
 *
 * - The candidates of a `unit_top` unit are its child units, each with its descendants, and
 *   "{unit} (direct)" for the people assigned to the `unit_top` unit itself; a person, heads
 *   included, belongs to the candidate of the unit they are assigned to.
 * - Candidates with fewer admitted people than the threshold merge into one residual ("Other teams
 *   in {unit}"); a residual still under it absorbs the smallest remaining sibling until it reaches
 *   it; if everything together is under it, that `unit_top` has no breakdown.
 * - Ties go to the candidate key, so the same people give the same groups.
 */

/** Where one admitted person sits: their `unit_top` unit and their candidate under it. */
export interface Placement {
  readonly personId: string;
  /** `null`: no `unit_top` (an unknown unit, or above the chosen level). */
  readonly unitTop: string | null;
  /** The child unit of `unitTop` the person is in, or `null` when assigned to `unitTop` itself. */
  readonly child: string | null;
}

export interface FormedGroup {
  /** Stable within the Round: `unit:<id>`, `direct:<unitTop>` or `residual:<unitTop>`. */
  readonly key: string;
  readonly unitTop: string;
  /** The child units it merges; `direct` stands for the people assigned to `unitTop` itself. */
  readonly members: readonly string[];
  readonly residual: boolean;
  readonly admitted: number;
}

export interface FormedGroups {
  readonly groups: readonly FormedGroup[];
  /** Each person's group key; `null` where their `unit_top` has no breakdown. */
  readonly assignment: ReadonlyMap<string, string | null>;
}

export const DIRECT = 'direct';

const candidateKey = (unitTop: string, member: string) => (member === DIRECT ? `direct:${unitTop}` : `unit:${member}`);

interface Candidate {
  readonly member: string;
  readonly people: string[];
}

function bySize(a: Candidate, b: Candidate): number {
  return a.people.length - b.people.length || (a.member < b.member ? -1 : a.member > b.member ? 1 : 0);
}

/** The Reporting Groups of every `unit_top` unit, for a threshold of admitted people (max(N + 2, 7), or 10). */
export function formReportingGroups(placements: readonly Placement[], threshold: number): FormedGroups {
  const assignment = new Map<string, string | null>();
  const tops = new Map<string, Map<string, Candidate>>();
  for (const placement of placements) {
    if (placement.unitTop === null) {
      assignment.set(placement.personId, null);
      continue;
    }
    const candidates = tops.get(placement.unitTop) ?? new Map<string, Candidate>();
    tops.set(placement.unitTop, candidates);
    const member = placement.child ?? DIRECT;
    const candidate = candidates.get(member) ?? { member, people: [] };
    candidate.people.push(placement.personId);
    candidates.set(member, candidate);
  }
  const groups: FormedGroup[] = [];
  for (const unitTop of [...tops.keys()].sort()) {
    const candidates = [...tops.get(unitTop)!.values()].sort(bySize);
    const total = candidates.reduce((sum, candidate) => sum + candidate.people.length, 0);
    if (total < threshold) {
      for (const candidate of candidates) for (const person of candidate.people) assignment.set(person, null);
      continue;
    }
    const small = candidates.filter(candidate => candidate.people.length < threshold);
    const large = candidates.filter(candidate => candidate.people.length >= threshold);
    const residual: Candidate[] = [...small];
    let size = residual.reduce((sum, candidate) => sum + candidate.people.length, 0);
    while (residual.length > 0 && size < threshold && large.length > 0) {
      const absorbed = large.shift()!;
      residual.push(absorbed);
      size += absorbed.people.length;
    }
    for (const candidate of large) {
      const key = candidateKey(unitTop, candidate.member);
      groups.push({ key, unitTop, members: [candidate.member], residual: false, admitted: candidate.people.length });
      for (const person of candidate.people) assignment.set(person, key);
    }
    if (residual.length === 0) continue;
    // A residual of one candidate is that candidate under its own name.
    const single = residual.length === 1 ? residual[0]! : null;
    const key = single ? candidateKey(unitTop, single.member) : `residual:${unitTop}`;
    const members = residual.map(candidate => candidate.member).sort();
    groups.push({ key, unitTop, members, residual: single === null, admitted: size });
    for (const candidate of residual) for (const person of candidate.people) assignment.set(person, key);
  }
  return { groups, assignment };
}
