/**
 * The pure core of the agreements part of the `rules` module (ADR 0005): what a Collective
 * Agreement offers the resolver on a date, given the Applicability Decision that holds and its
 * approved Clause Versions. No I/O: the agreements source reads the rows and calls these.
 *
 * Three dates are kept apart, because mixing the signature date, registration, term and economic
 * effect is one of the costliest errors:
 * - the agreement's **term** (`validFrom`..`validTo`, both inclusive);
 * - each Clause Version's **economic effect** (`effectFrom`..`effectTo`, inclusive; by default the
 *   term), which may start before the version was approved (a retroactive clause);
 * - the **applicability** of the agreement to an Establishment or a relationship (the decision's
 *   half-open Timeline interval).
 *
 * A candidate exists only inside all three, only from a confirmed "applies", and only from an
 * approved version. A version with no typed value is offered with `value: null`, which the
 * resolver turns into "needs review". There is no ultra-activity: after its term an agreement
 * offers nothing (CLT art. 614, §3º; STF ADPF 323).
 */
import type { Id } from '../../ids';
import { Instant, LocalDate } from '../../time';
import type { CandidateFacts, OfferedCandidate, RuleParameter } from './decide';
import { type RuleEntry, decodeRuleEntry } from './qualifiers';

/** The outcomes of an Applicability Decision. */
export const APPLICABILITY_OUTCOMES = ['applies', 'does_not_apply', 'uncertain', 'conflict'] as const;
export type ApplicabilityOutcome = (typeof APPLICABILITY_OUTCOMES)[number];

/** What a Country Pack may propose: it never proposes a conflict, which only a person records. */
export const PROPOSAL_OUTCOMES = ['applies', 'does_not_apply', 'uncertain'] as const;
export type ProposalOutcome = (typeof PROPOSAL_OUTCOMES)[number];

/** `proposed` waits for a person; `confirmed` is the person's decision. */
export const DECISION_STATES = ['proposed', 'confirmed'] as const;
export type DecisionState = (typeof DECISION_STATES)[number];

/** Why a proposal was written: asked for, the employment context changed, or a new agreement arrived. */
export const DECISION_TRIGGERS = ['proposal', 'context_change', 'new_agreement'] as const;
export type DecisionTrigger = (typeof DECISION_TRIGGERS)[number];

/** Who a decision is about: everyone working at an Establishment, or one relationship. */
export const DECISION_TARGETS = ['establishment', 'relationship'] as const;
export type DecisionTarget = (typeof DECISION_TARGETS)[number];

/** The parties of an agreement: the workers' union, the employers' union, an employer (an ACT). */
export const PARTY_ROLES = ['worker_union', 'employer_union', 'employer'] as const;
export type PartyRole = (typeof PARTY_ROLES)[number];

/** Where an agreement stands on a date. */
export const TERM_STATUSES = ['upcoming', 'in_force', 'expired'] as const;
export type TermStatus = (typeof TERM_STATUSES)[number];

/** The states of a Clause Version: a draft can still be edited away; an approved one never changes. */
export const CLAUSE_VERSION_STATES = ['draft', 'approved'] as const;
export type ClauseVersionState = (typeof CLAUSE_VERSION_STATES)[number];

/** An inclusive term: `to` is the last day, `null` with no end. */
export interface Term {
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

/** Where a term stands on a date. */
export function termStatus(term: Term, on: LocalDate): TermStatus {
  if (on < term.from) return 'upcoming';
  if (term.to !== null && on > term.to) return 'expired';
  return 'in_force';
}

const inTerm = (term: Term, on: LocalDate) => termStatus(term, on) === 'in_force';

/** The decision that holds for a relationship: its own, else its Establishment's. */
export interface DecisionReading {
  readonly rowId: Id;
  readonly target: DecisionTarget;
  readonly state: DecisionState;
  readonly outcome: ApplicabilityOutcome;
  /** Half-open: `to` is the first day it no longer holds. */
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

/** A relationship's own decision prevails over its Establishment's; with neither, nothing holds. */
export function decisionFor(own: DecisionReading | null, establishment: DecisionReading | null): DecisionReading | null {
  return own ?? establishment;
}

/** Only a person's confirmed "applies" feeds the resolver (ADR 0005, item 7). */
export function feedsResolver(decision: DecisionReading | null): decision is DecisionReading {
  return decision !== null && decision.state === 'confirmed' && decision.outcome === 'applies';
}

/** One Clause Version as the source reads it. */
export interface ClauseVersionFacts {
  readonly id: Id;
  readonly revision: number;
  readonly state: ClauseVersionState;
  /** The typed value in its stored form, or `null` for a narrative clause. */
  readonly value: string | null;
  /** Inclusive; `null` from the agreement's start or to its end. */
  readonly effectFrom: LocalDate | null;
  readonly effectTo: LocalDate | null;
  readonly approvedAt: Instant | null;
}

/** One clause of an agreement that sets a Rule Parameter, with its versions. */
export interface ClauseFacts {
  readonly id: Id;
  readonly number: string;
  readonly title: string;
  readonly parameterKey: string | null;
  readonly versions: readonly ClauseVersionFacts[];
}

/** The agreement as the source reads it: an addendum's clauses come with its principal's. */
export interface AgreementFacts {
  readonly id: Id;
  readonly title: string;
  /** The pack's instrument code (`cct`, `act`); the `br` precedence reads it (CLT art. 620). */
  readonly instrument: string;
  readonly term: Term;
  readonly clauses: readonly ClauseFacts[];
}

/** The effect of a version, defaulting to the agreement's term. */
export function effectOf(version: Pick<ClauseVersionFacts, 'effectFrom' | 'effectTo'>, term: Term): Term {
  return { from: version.effectFrom ?? term.from, to: version.effectTo ?? term.to };
}

/**
 * The approved version of a clause whose economic effect covers the date: the highest revision
 * among them, so a later version that retroacts replaces an earlier one on the days it covers. As
 * known at an instant, versions approved later are not seen.
 */
export function versionOn(clause: ClauseFacts, term: Term, on: LocalDate, asKnownAt: Instant | null): ClauseVersionFacts | null {
  const covering = clause.versions
    .filter(version => version.state === 'approved' && version.approvedAt !== null)
    .filter(version => asKnownAt === null || !Instant.isAfter(version.approvedAt!, asKnownAt))
    .filter(version => inTerm(effectOf(version, term), on));
  return covering.reduce<ClauseVersionFacts | null>((best, version) => (best === null || version.revision > best.revision ? version : best), null);
}

/** The first day after an inclusive end. */
const after = (last: LocalDate | null) => (last === null ? null : LocalDate.addDays(last, 1));

const earlierEnd = (a: LocalDate | null, b: LocalDate | null) => {
  if (a === null) return b;
  if (b === null) return a;
  return LocalDate.min(a, b);
};

export interface AgreementCandidatesInput {
  readonly parameter: RuleParameter;
  readonly date: LocalDate;
  readonly asKnownAt: Instant | null;
  readonly decision: DecisionReading | null;
  /** The principal first, then its addenda. */
  readonly agreements: readonly AgreementFacts[];
}

/**
 * The candidates the agreements offer for one parameter on a date: none unless the decision that
 * holds is a confirmed "applies"; then one per clause on the parameter with an approved version in
 * effect, inside the agreement's term. `validTo` is half-open, as every candidate's is.
 */
export function agreementCandidates(input: AgreementCandidatesInput): OfferedCandidate[] {
  const { decision, date, parameter } = input;
  if (!feedsResolver(decision)) return [];
  if (date < decision.from || (decision.to !== null && date >= decision.to)) return [];
  const candidates: OfferedCandidate[] = [];
  for (const agreement of input.agreements) {
    if (!inTerm(agreement.term, date)) continue;
    for (const clause of agreement.clauses) {
      if (clause.parameterKey !== parameter.key) continue;
      const version = versionOn(clause, agreement.term, date, input.asKnownAt);
      if (!version) continue;
      const effect = effectOf(version, agreement.term);
      const value: RuleEntry | null = version.value === null ? null : decodeRuleEntry(parameter, version.value);
      const facts: CandidateFacts = { instrument: agreement.instrument, agreementId: agreement.id, clause: clause.number, revision: version.revision };
      candidates.push({
        id: `collective_agreement:${version.id}`,
        source: 'collective_agreement',
        value,
        validFrom: LocalDate.max(LocalDate.max(agreement.term.from, effect.from), decision.from),
        validTo: earlierEnd(earlierEnd(after(agreement.term.to), after(effect.to)), decision.to),
        origin: {
          labelKey: 'huvela.agreements.sources.collective_agreement',
          label: agreement.title,
          reference: `${clause.number} ${clause.title}`.trim(),
          pin: null,
          recordId: clause.id,
          versionId: version.id,
          recordedAt: version.approvedAt,
        },
        facts,
      });
    }
  }
  return candidates;
}

/** A believed decision row, as a retroactive approval reads it. */
export interface DecisionRow {
  readonly id: Id;
  readonly state: DecisionState;
  readonly outcome: ApplicabilityOutcome;
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

/** One restatement of a decision row: the interval to write again, recording the new version. */
export interface Restatement {
  readonly rowId: Id;
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

/**
 * What approving a Clause Version changes in the past. A version whose economic effect starts
 * before the day it is approved is retroactive (a clause may reach back to the base date,
 * the "data-base"): every confirmed "applies" row that holds on a
 * day between the effect's start and the approval is restated from the effect's start, so a Period
 * Lock that pinned that row records a Period Impact for its owner. Closed periods are never
 * recalculated. A version that is not retroactive restates nothing.
 */
export function retroactiveRestatements(rows: readonly DecisionRow[], effect: Term, approvedOn: LocalDate): Restatement[] {
  if (effect.from >= approvedOn) return [];
  const lastPast = LocalDate.addDays(approvedOn, -1);
  const until = effect.to === null ? lastPast : LocalDate.min(effect.to, lastPast);
  return rows
    .filter(row => row.state === 'confirmed' && row.outcome === 'applies')
    .filter(row => row.from <= until && (row.to === null || row.to > effect.from))
    .map(row => ({ rowId: row.id, from: LocalDate.max(row.from, effect.from), to: row.to }));
}

/** Two inclusive terms checked against each other: an addendum lives inside its principal's term. */
export function termWithin(inner: Term, outer: Term): boolean {
  if (inner.from < outer.from) return false;
  if (outer.to === null) return true;
  return inner.to !== null && inner.to <= outer.to;
}

// ---------------------------------------------------------------------------------------------
// Proposing applicability: what a pack is asked, and the first step the kernel takes itself

/** One line of an agreement's scope. */
export interface ScopeLine {
  readonly legalEntityId: Id;
  /** `null`: every Establishment of the Legal Entity. */
  readonly establishmentId: Id | null;
  /** The professional category the agreement declares for this line, if any. */
  readonly category: string | null;
}

/** Who applicability is proposed for: everyone at an Establishment, or one relationship (whose work setting may be unknown). */
export type ApplicabilityTarget
  = | { readonly kind: 'establishment'; readonly legalEntityId: Id; readonly establishmentId: Id }
    | { readonly kind: 'relationship'; readonly legalEntityId: Id; readonly establishmentId: Id | 'unknown' };

/** What a pack is asked when it proposes applicability: one agreement, one target, one date. */
export interface ApplicabilityQuestion {
  readonly agreement: { readonly instrument: string; readonly validFrom: LocalDate; readonly validTo: LocalDate | null };
  readonly scope: readonly ScopeLine[];
  readonly target: ApplicabilityTarget;
  readonly date: LocalDate;
}

/** A pack's proposal, with the copy keys of its reasons. It is never a decision. */
export interface ApplicabilityProposal {
  readonly outcome: ProposalOutcome;
  readonly reasons: readonly string[];
}

/** A question the target's scope lines already cover: what a pack's proposer weighs. */
export interface CoveredQuestion extends ApplicabilityQuestion {
  /** The scope lines that cover the target's Legal Entity and Establishment (at least one). */
  readonly covering: readonly ScopeLine[];
}

/** What `scopeCovering` answers: a proposal already, or the scope lines that cover the target. */
export type ScopeCoverage
  = | { readonly proposal: ApplicabilityProposal }
    | { readonly lines: readonly ScopeLine[] };

/**
 * The first step of every proposal, taken by the kernel before it asks the pack: outside the term,
 * or with no scope line for the target's Legal Entity and Establishment, the agreement does not
 * apply; an unknown work setting is uncertain. Otherwise it returns the scope lines that cover the
 * target, for the pack to weigh.
 */
export function scopeCovering(question: ApplicabilityQuestion): ScopeCoverage {
  const { agreement, target, date } = question;
  const answer = (outcome: ProposalOutcome, reason: string): ScopeCoverage => ({ proposal: { outcome, reasons: [`huvela.agreements.reasons.${reason}`] } });
  if (date < agreement.validFrom || (agreement.validTo !== null && date > agreement.validTo)) return answer('does_not_apply', 'outside_term');
  const ofEntity = question.scope.filter(line => line.legalEntityId === target.legalEntityId);
  if (ofEntity.length === 0) return answer('does_not_apply', 'legal_entity_not_in_scope');
  if (target.establishmentId === 'unknown') return answer('uncertain', 'work_setting_unknown');
  const lines = ofEntity.filter(line => line.establishmentId === null || line.establishmentId === target.establishmentId);
  if (lines.length === 0) return answer('does_not_apply', 'establishment_not_in_scope');
  return { lines };
}
