/**
 * The `br` precedence functions of the vacation Rule Parameters: pure, one rule per parameter,
 * never a global chain.
 *
 * - `time-off.vacation_notice_days`, `time-off.vacation_extra_days` and
 *   `time-off.vacation_start_restricted_days` read their statutory value from the dataset; a
 *   Collective Agreement (an ACT over a CCT, CLT art. 620) or a policy applies only when it
 *   improves it, which for all three means more days. A value below the statute is a floor
 *   violation and is never applied.
 * - `time-off.vacation_alert_lead_days` is a Company Policy with no statutory value: the policy
 *   wins; with none the area uses its own default and says so.
 *
 * Sources: CLT arts. 130, 134 §3º, 135, 611-A, 611-B and 620. Not
 * legal advice.
 */
import type { Candidate, FloorCheck, PrecedenceDecision, PrecedenceInput } from '../../../../kernel/rules/ports';
import type { BrCltVacationRules } from './content';

const REVIEW_FLOOR = 'huvela.rules.reasons.floor_violation';
const REVIEW_UNTYPED = 'huvela.rules.reasons.untyped_candidate';
const NO_CANDIDATE = 'huvela.rules.reasons.no_candidate';

type Conflict = { readonly conflict: readonly string[] };

const isConflict = (value: unknown): value is Conflict => typeof value === 'object' && value !== null && 'conflict' in value;

/** One candidate of a rank: none, the first of several that agree, or a conflict. */
function single(candidates: readonly Candidate[]): Candidate | null | Conflict {
  if (candidates.length === 0) return null;
  if (new Set(candidates.map(candidate => String(candidate.value))).size > 1) return { conflict: candidates.map(candidate => candidate.id) };
  return candidates[0]!;
}

/** The governing Collective Agreement: an ACT over a CCT on the same matter (CLT art. 620). */
function collectiveBase(candidates: readonly Candidate[]): Candidate | null | Conflict {
  const agreements = candidates.filter(candidate => candidate.source === 'collective_agreement');
  const acts = agreements.filter(candidate => candidate.facts.instrument === 'act');
  return single(acts.length > 0 ? acts : agreements);
}

/** What a statutory floor reads from the dataset. */
export interface Floor {
  readonly value: number;
  readonly reference: string;
}

/** The statutory candidate of a floor parameter. */
export const statutoryOf = (read: (content: BrCltVacationRules) => Floor) => (content: BrCltVacationRules) => {
  const floor = read(content);
  return { value: floor.value, reference: floor.reference };
};

/**
 * Precedence of a parameter that may only be raised above the statute: every candidate is checked
 * against the floor; the base is the governing agreement, else the statute; a policy or an
 * individual agreement above the base wins, and two of them that differ are a conflict.
 */
export function upOnly(read: (content: BrCltVacationRules) => Floor) {
  return (input: PrecedenceInput<BrCltVacationRules>): PrecedenceDecision => {
    const floor = input.statutory ? read(input.statutory) : { value: 0, reference: '' };
    if (input.candidates.some(candidate => candidate.value === null)) return { status: 'needs_review', reasonKey: REVIEW_UNTYPED, floorChecks: [] };
    const floorChecks: FloorCheck[] = input.candidates
      .filter(candidate => candidate.source !== 'statutory')
      .map(candidate => ({
        candidateId: candidate.id,
        bound: 'minimum',
        limit: floor.value,
        passed: Number(candidate.value) >= floor.value,
        reference: floor.reference,
      }));
    if (floorChecks.some(check => !check.passed)) return { status: 'needs_review', reasonKey: REVIEW_FLOOR, floorChecks };

    const collective = collectiveBase(input.candidates);
    if (isConflict(collective)) return { status: 'conflict', between: collective.conflict, floorChecks };
    const base = collective ?? input.candidates.find(candidate => candidate.source === 'statutory') ?? null;
    const above = input.candidates
      .filter(candidate => candidate.source === 'company_policy' || candidate.source === 'individual_agreement')
      .filter(candidate => base === null || Number(candidate.value) > Number(base.value));
    if (above.length === 0) {
      if (!base) return { status: 'needs_review', reasonKey: NO_CANDIDATE, floorChecks };
      return { status: 'resolved', winner: base.id, floorChecks };
    }
    const chosen = single(above);
    if (isConflict(chosen)) return { status: 'conflict', between: chosen.conflict, floorChecks };
    const winner = above.find(candidate => candidate.source === 'individual_agreement') ?? chosen!;
    return { status: 'resolved', winner: winner.id, floorChecks };
  };
}

/** Precedence of a Company Policy parameter with no statutory value: the policy, or nothing. */
export function policyOnly(input: PrecedenceInput<BrCltVacationRules>): PrecedenceDecision {
  const policies = input.candidates.filter(candidate => candidate.source === 'company_policy' && candidate.value !== null);
  const chosen = single(policies);
  if (chosen === null) return { status: 'needs_review', reasonKey: NO_CANDIDATE, floorChecks: [] };
  if (isConflict(chosen)) return { status: 'conflict', between: chosen.conflict, floorChecks: [] };
  return { status: 'resolved', winner: chosen.id, floorChecks: [] };
}
