/**
 * The `br` precedence functions of the two example Rule Parameters (ADR 0005): pure, one per
 * parameter, never a global chain and never a generic "most favourable" rule.
 *
 * - Between Collective Agreements, an ACT prevails over a CCT on the same matter (CLT art. 620);
 *   two agreements of the same instrument with different values are a conflict for a person.
 * - A clause that could not be typed forces review ("não automatizar uma cláusula ambígua").
 * - A value outside the legal limit is a floor violation, never applied (arts. 611-B, 59).
 *
 * Sources: CLT, arts. 59, 611-A, 611-B and 620. Not legal advice.
 */
import type { Candidate, FloorCheck, PrecedenceDecision, PrecedenceInput } from '../../../../kernel/rules';
import { Rate } from '../../../../kernel/quantities';
import type { BrRulesExamples } from './examples-dataset';

const REVIEW_FLOOR = 'huvela.rules.reasons.floor_violation';
const REVIEW_UNTYPED = 'huvela.rules.reasons.untyped_candidate';

/** The instrument of a Collective Agreement candidate, as the agreements source states it. */
const instrumentOf = (candidate: Candidate) => candidate.facts.instrument;

const typed = (candidates: readonly Candidate[]) => candidates.filter(candidate => candidate.value !== null);

const sameValue = (candidates: readonly Candidate[]) => new Set(candidates.map(candidate => String(candidate.value))).size <= 1;

/**
 * One candidate of a rank: none, the only one, the first of several that agree, or a conflict
 * between several that do not.
 */
function single(candidates: readonly Candidate[]): Candidate | null | { conflict: readonly string[] } {
  if (candidates.length === 0) return null;
  if (!sameValue(candidates)) return { conflict: candidates.map(candidate => candidate.id) };
  return candidates[0]!;
}

const isConflict = (value: unknown): value is { conflict: readonly string[] } => typeof value === 'object' && value !== null && 'conflict' in value;

/** The governing Collective Agreement: an ACT over a CCT on the same matter (CLT art. 620). */
function collectiveBase(candidates: readonly Candidate[]): Candidate | null | { conflict: readonly string[] } {
  const agreements = candidates.filter(candidate => candidate.source === 'collective_agreement');
  const acts = agreements.filter(candidate => instrumentOf(candidate) === 'act');
  if (acts.length > 0) return single(acts);
  return single(agreements);
}

const rate = (value: Candidate['value']) => Rate.parse(String(value));

/** The statutory value of the overtime premium: the legal minimum. */
export function overtimePremiumStatutory(content: BrRulesExamples) {
  return { value: content.overtimePremium.minimum, reference: content.overtimePremium.reference };
}

/**
 * Overtime premium. The legal minimum of 50% binds every source (CF art. 7º, XVI; CLT art. 59, §1º;
 * art. 611-B forbids reducing it collectively). The base is the governing Collective Agreement (an
 * ACT over a CCT, art. 620), else the law. A Company Policy or an individual agreement applies only
 * where it is above that base (an employer may grant more than it must); if both are above it and
 * differ, a person decides.
 */
export function overtimePremiumPrecedence(input: PrecedenceInput<BrRulesExamples>): PrecedenceDecision {
  const minimum = input.statutory!.overtimePremium;
  const floorChecks: FloorCheck[] = typed(input.candidates)
    .filter(candidate => candidate.source !== 'statutory')
    .map(candidate => ({
      candidateId: candidate.id,
      bound: 'minimum',
      limit: minimum.minimum,
      passed: rate(candidate.value).compare(Rate.parse(minimum.minimum)) >= 0,
      reference: minimum.reference,
    }));
  if (floorChecks.some(check => !check.passed)) return { status: 'needs_review', reasonKey: REVIEW_FLOOR, floorChecks };
  if (input.candidates.some(candidate => candidate.value === null)) return { status: 'needs_review', reasonKey: REVIEW_UNTYPED, floorChecks };

  const collective = collectiveBase(input.candidates);
  if (isConflict(collective)) return { status: 'conflict', between: collective.conflict, floorChecks };
  const base = collective ?? input.candidates.find(candidate => candidate.source === 'statutory');
  const above = input.candidates
    .filter(candidate => candidate.source === 'company_policy' || candidate.source === 'individual_agreement')
    .filter(candidate => !base || rate(candidate.value).compare(rate(base.value)) > 0);
  if (above.length === 0) {
    if (!base) return { status: 'needs_review', reasonKey: 'huvela.rules.reasons.no_candidate', floorChecks };
    return { status: 'resolved', winner: base.id, floorChecks };
  }
  if (!sameValue(above)) return { status: 'conflict', between: above.map(candidate => candidate.id), floorChecks };
  const winner = above.find(candidate => candidate.source === 'individual_agreement') ?? above[0]!;
  return { status: 'resolved', winner: winner.id, floorChecks };
}

/** The statutory value of the hour-bank window: no hour bank without an agreement. */
export function hourBankWindowStatutory(content: BrRulesExamples) {
  return { value: content.hourBankWindow.withoutAgreement, reference: content.hourBankWindow.reference };
}

/**
 * Hour-bank compensation window, in months. Each source has its own legal maximum: a Company Policy
 * only the same month (CLT art. 59, §6º, tacit individual agreement), an individual written agreement
 * six months (§5º), a Collective Agreement one year (§2º; art. 611-A, II). The instrument that
 * enables the longer bank governs: a Collective Agreement (an ACT over a CCT, art. 620), then an
 * individual agreement, then the Company Policy, then the law.
 */
export function hourBankWindowPrecedence(input: PrecedenceInput<BrRulesExamples>): PrecedenceDecision {
  const limits = input.statutory!.hourBankWindow;
  const maximumOf: Partial<Record<Candidate['source'], number>> = {
    company_policy: limits.sameMonth,
    individual_agreement: limits.individualWrittenMaximum,
    collective_agreement: limits.collectiveMaximum,
  };
  const floorChecks: FloorCheck[] = typed(input.candidates)
    .filter(candidate => maximumOf[candidate.source] !== undefined)
    .map(candidate => ({
      candidateId: candidate.id,
      bound: 'maximum',
      limit: maximumOf[candidate.source]!,
      passed: Number(candidate.value) <= maximumOf[candidate.source]!,
      reference: limits.reference,
    }));
  if (floorChecks.some(check => !check.passed)) return { status: 'needs_review', reasonKey: REVIEW_FLOOR, floorChecks };
  if (input.candidates.some(candidate => candidate.value === null)) return { status: 'needs_review', reasonKey: REVIEW_UNTYPED, floorChecks };

  const ranks = [
    () => collectiveBase(input.candidates),
    () => single(input.candidates.filter(candidate => candidate.source === 'individual_agreement')),
    () => single(input.candidates.filter(candidate => candidate.source === 'company_policy')),
    () => single(input.candidates.filter(candidate => candidate.source === 'statutory')),
  ];
  for (const rank of ranks) {
    const found = rank();
    if (isConflict(found)) return { status: 'conflict', between: found.conflict, floorChecks };
    if (found) return { status: 'resolved', winner: found.id, floorChecks };
  }
  return { status: 'needs_review', reasonKey: 'huvela.rules.reasons.no_candidate', floorChecks };
}
