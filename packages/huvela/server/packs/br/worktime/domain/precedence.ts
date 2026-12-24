/**
 * The `br` precedence functions of the `worktime.*` Rule Parameters (ADR 0005): pure, one per
 * parameter, built from how the law binds the value in the dataset `worktime.limits` (`bound`).
 * Never a global chain and never a generic "most favourable" rule.
 *
 * - Between Collective Agreements, an ACT prevails over a CCT on the same matter (CLT art. 620);
 *   two agreements of the same instrument with different values are a conflict for a person.
 * - A clause that could not be typed forces review.
 * - `minimum`: every source at least the floor (a Collective Agreement down to its own floor where
 *   the law allows it); the governing agreement is the base, a Company Policy or an individual
 *   agreement above it applies (an employer may grant more than it must).
 * - `maximum`: every source at most the ceiling; the governing agreement, else an individual
 *   agreement, else the Company Policy, else the law.
 * - `fixed`: a value other than the law's needs a person (an altered night window cannot be ranked
 *   mechanically).
 * - `default`: the law sets nothing; any source replaces Huvela's default, in the same ranks.
 *
 * Sources: CLT arts. 611-A, 611-B and 620, and the legal basis each dataset value names. Not legal
 * advice.
 */
import { Rate } from '../../../../kernel/quantities';
import type { Candidate, FloorCheck, PrecedenceDecision, PrecedenceInput, RuleValue, RuleValueType } from '../../../../kernel/rules';
import type { BrLimit, BrWorktimeLimits } from './limits-dataset';

/** Compares two values of one type: rates exactly, numbers as numbers, `false` before `true`. */
function compareRuleValues(type: RuleValueType, a: RuleValue, b: RuleValue): number {
  if (type === 'rate') return Rate.parse(String(a)).compare(Rate.parse(String(b)));
  if (type === 'boolean') return Number(a === true) - Number(b === true);
  return Number(a) - Number(b);
}

const REVIEW_FLOOR = 'huvela.rules.reasons.floor_violation';
const REVIEW_UNTYPED = 'huvela.rules.reasons.untyped_candidate';
const REVIEW_FIXED = 'huvela.pack.br.worktime.reasons.fixed_by_law';
const NO_CANDIDATE = 'huvela.rules.reasons.no_candidate';

const sameValue = (candidates: readonly Candidate[]) => new Set(candidates.map(candidate => String(candidate.value))).size <= 1;

function single(candidates: readonly Candidate[]): Candidate | null | { conflict: readonly string[] } {
  if (candidates.length === 0) return null;
  if (!sameValue(candidates)) return { conflict: candidates.map(candidate => candidate.id) };
  return candidates[0]!;
}

const isConflict = (value: unknown): value is { conflict: readonly string[] } => typeof value === 'object' && value !== null && 'conflict' in value;

/** The governing Collective Agreement: an ACT over a CCT on the same matter (CLT art. 620). */
function collectiveBase(candidates: readonly Candidate[]): Candidate | null | { conflict: readonly string[] } {
  const agreements = candidates.filter(candidate => candidate.source === 'collective_agreement');
  const acts = agreements.filter(candidate => candidate.facts.instrument === 'act');
  return single(acts.length > 0 ? acts : agreements);
}

/** The statutory candidate of a parameter: its value in the dataset, or none. */
export function limitStatutory(name: string) {
  return (content: BrWorktimeLimits) => {
    const limit = content.limits[name];
    return limit ? { value: limit.value, reference: limit.reference, facts: { bound: limit.bound } } : null;
  };
}

function untypedOrBelow(input: PrecedenceInput<BrWorktimeLimits>, checks: FloorCheck[]): PrecedenceDecision | null {
  if (checks.some(check => !check.passed)) return { status: 'needs_review', reasonKey: REVIEW_FLOOR, floorChecks: checks };
  if (input.candidates.some(candidate => candidate.value === null)) return { status: 'needs_review', reasonKey: REVIEW_UNTYPED, floorChecks: checks };
  return null;
}

/** The ranks of a `maximum` or `default` parameter: agreement, individual, policy, the law (or Huvela's default). */
function ranked(input: PrecedenceInput<BrWorktimeLimits>, checks: FloorCheck[]): PrecedenceDecision {
  const ranks = [
    () => collectiveBase(input.candidates),
    () => single(input.candidates.filter(candidate => candidate.source === 'individual_agreement')),
    () => single(input.candidates.filter(candidate => candidate.source === 'company_policy')),
    () => single(input.candidates.filter(candidate => candidate.source === 'statutory')),
  ];
  for (const rank of ranks) {
    const found = rank();
    if (isConflict(found)) return { status: 'conflict', between: found.conflict, floorChecks: checks };
    if (found) return { status: 'resolved', winner: found.id, floorChecks: checks };
  }
  return { status: 'needs_review', reasonKey: NO_CANDIDATE, floorChecks: checks };
}

function limitOf(input: PrecedenceInput<BrWorktimeLimits>, name: string): BrLimit | null {
  return input.statutory?.limits[name] ?? null;
}

/** A parameter the law gives a floor: premiums, rest minima, break minima. */
function minimum(name: string) {
  return (input: PrecedenceInput<BrWorktimeLimits>): PrecedenceDecision => {
    const limit = limitOf(input, name);
    const type = input.parameter.type;
    const checks: FloorCheck[] = limit === null
      ? []
      : input.candidates.filter(candidate => candidate.source !== 'statutory' && candidate.value !== null).map((candidate) => {
          const collectiveFloor = input.statutory?.collectiveMinimums[name];
          const floor = candidate.source === 'collective_agreement' && collectiveFloor !== undefined ? collectiveFloor : limit.value;
          return {
            candidateId: candidate.id,
            bound: 'minimum' as const,
            limit: floor,
            passed: compareRuleValues(type, candidate.value!, floor) >= 0,
            reference: limit.reference,
          };
        });
    const refused = untypedOrBelow(input, checks);
    if (refused) return refused;
    const collective = collectiveBase(input.candidates);
    if (isConflict(collective)) return { status: 'conflict', between: collective.conflict, floorChecks: checks };
    const base = collective ?? input.candidates.find(candidate => candidate.source === 'statutory') ?? null;
    const above = input.candidates
      .filter(candidate => candidate.source === 'company_policy' || candidate.source === 'individual_agreement')
      .filter(candidate => !base || compareRuleValues(type, candidate.value!, base.value!) > 0);
    if (above.length === 0) {
      if (!base) return { status: 'needs_review', reasonKey: NO_CANDIDATE, floorChecks: checks };
      return { status: 'resolved', winner: base.id, floorChecks: checks };
    }
    if (!sameValue(above)) return { status: 'conflict', between: above.map(candidate => candidate.id), floorChecks: checks };
    const winner = above.find(candidate => candidate.source === 'individual_agreement') ?? above[0]!;
    return { status: 'resolved', winner: winner.id, floorChecks: checks };
  };
}

/** A parameter the law caps: overtime per day, tolerance, consecutive days, standard hours. */
function maximum(name: string) {
  return (input: PrecedenceInput<BrWorktimeLimits>): PrecedenceDecision => {
    const limit = limitOf(input, name);
    const checks: FloorCheck[] = limit === null
      ? []
      : input.candidates.filter(candidate => candidate.source !== 'statutory' && candidate.value !== null).map(candidate => ({
          candidateId: candidate.id,
          bound: 'maximum' as const,
          limit: limit.value,
          passed: compareRuleValues(input.parameter.type, candidate.value!, limit.value) <= 0,
          reference: limit.reference,
        }));
    return untypedOrBelow(input, checks) ?? ranked(input, checks);
  };
}

/** A value the law fixes: another value needs a person. */
function fixed(name: string) {
  return (input: PrecedenceInput<BrWorktimeLimits>): PrecedenceDecision => {
    const limit = limitOf(input, name);
    const untyped = untypedOrBelow(input, []);
    if (untyped) return untyped;
    const statutory = input.candidates.find(candidate => candidate.source === 'statutory');
    const different = input.candidates.filter(candidate => candidate.source !== 'statutory' && limit !== null && String(candidate.value) !== String(limit.value));
    if (different.length > 0) return { status: 'needs_review', reasonKey: REVIEW_FIXED, floorChecks: [] };
    if (!statutory) return { status: 'needs_review', reasonKey: NO_CANDIDATE, floorChecks: [] };
    return { status: 'resolved', winner: statutory.id, floorChecks: [] };
  };
}

/** A value the law does not set: any source replaces Huvela's default. */
function customerFirst() {
  return (input: PrecedenceInput<BrWorktimeLimits>): PrecedenceDecision => untypedOrBelow(input, []) ?? ranked(input, []);
}

/** The precedence function of a parameter, by the bound the dataset gives it (`default` when it has none). */
export function limitPrecedence(name: string, bound: BrLimit['bound'] | 'none') {
  switch (bound) {
    case 'minimum': return minimum(name);
    case 'maximum': return maximum(name);
    case 'fixed': return fixed(name);
    default: return customerFirst();
  }
}
