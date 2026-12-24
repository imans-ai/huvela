/**
 * Server entry point of the `rules` kernel module: the Rule Parameter resolver and Company Policies
 * (ADR 0005). The agreements part (Collective Agreements, Applicability Decisions, individual
 * agreements) adds itself as candidate sources.
 *
 * The module's only public surface (ADR 0010). An area declares a typed Rule Parameter once and
 * asks one question:
 *
 * - `resolveRuleParameter(ctx, { parameter, relationshipId, date, asKnownAt?, qualifiers? })`:
 *   `resolved`, `needs_review`, `conflict`, `unsupported` or `stale_dataset`, with the value and
 *   unit, the winner (and, for a qualified parameter, the row it came from), every candidate with
 *   its source and origin, the floor checks, and the pins (pack release, dataset version and hash,
 *   the winning record's version) a calculation stores. A closing passes the Resolution's
 *   `readings` to its Period Lock's `uses` and its `watches` to the lock's `watches`: every write
 *   that can change a resolution reports itself to the stream `rules.resolution`, and publishes
 *   `rules.resolution.changed.v1` for owners that recompute what is still open.
 * - Values: `rate`, `integer`, `duration`, `boolean`, `money` (`{ amount, currency, unit }`,
 *   compared only in one currency and unit: a mismatch is `needs_review`; never converted),
 *   `date`, `month_day`. Qualified parameters declare a closed qualifier schema; their sources
 *   offer rows, and no matching row is `needs_review`, several are a `conflict`.
 * - Declaring: `defineRuleParameter` in the area's own `ports.ts` (so packs can implement it), and
 *   `registerRuleParameter` from its composition file. Packs write `implementRuleParameter` in their
 *   `rules/` sub-folder; the rules composition file registers them (`registerRuleImplementation`).
 * - Sources: `registerCandidateSource({ name, gather })`: a source returns the candidates in force
 *   for a request (parameter, Legal Entity, relationship and its employment context, date, as known
 *   at, qualifiers) with the Timeline readings it read, and never ranks them.
 * - Company Policies: `setCompanyPolicy` (a version from a date, validated by the pack; a Change or
 *   a Correction), `listCompanyPolicies`, `getCompanyPolicy` (history and the outcome against the law).
 * - Collective Agreements: `registerAgreement` (instrument, parties, term, source Document, first
 *   scope; an addendum of a principal; a renewal of a predecessor), `addAgreementScope`,
 *   `addClause`, `draftClauseVersion`, `approveClauseVersion` (immutable from then on),
 *   `listAgreements`, `getAgreement`.
 * - Applicability Decisions: `proposeApplicability` (the pack proposes, for an agreement's
 *   Establishments or named relationships), `confirmApplicability` (one or many at once, with
 *   evidence), `applicabilityOverview` (by Establishment, with what waits for a person),
 *   `applicabilityReadings` (what a calculation pins), `reconsiderRelationship` and the event types
 *   it reacts to (`movementApplied`, `relationshipConfirmed`).
 * - Individual Agreements: `recordIndividualAgreement` (the value read from an Acceptance),
 *   `listIndividualAgreements`.
 *
 * Hidden: gathering candidates, reading the employment context to pick the pack, reading the
 * Statutory Dataset on the date, calling the pack's pure precedence function per parameter, the
 * floors, and refusing to resolve a value without its provenance; for agreements, the immutability
 * of approved Clause Versions, the pack's applicability proposer, the separate dates of term,
 * economic effect and applicability, narrative clauses forcing review, retroactive clauses
 * restating decisions so Period Locks record Period Impacts, and the agreements' candidate sources.
 * Never exposed: a global precedence chain, a stored formula, a "most favourable" shortcut,
 * applicability without a person's decision, editing an approved Clause Version, an agreement
 * treated as a Company Policy.
 */
export { CANDIDATE_SOURCES, RESOLUTION_STATUSES } from './domain/decide';
export type {
  Candidate, CandidateFacts, CandidateOrigin, CandidateRow, CandidateSourceKind, Decision, FloorCheck, OfferedCandidate, ParameterRules,
  PrecedenceDecision, PrecedenceInput, ResolutionStatus, RuleParameter, RulesDatasetPin,
} from './domain/decide';
export {
  MONEY_UNITS, RULE_UNITS, RULE_VALUE_TYPES, comparableRuleValues, compareRuleValues, parseRuleValue, ruleValueKey, sameRuleValue,
} from './domain/values';
export type { MoneyUnit, MoneyValue, RuleUnit, RuleValue, RuleValueType } from './domain/values';
export { parseRuleEntry } from './domain/qualifiers';
export type { QualifiedRow, QualifiedRows, QualifierSchema, QualifierSpec, QualifierValues, RuleEntry } from './domain/qualifiers';
export { defineRuleParameter, implementRuleParameter } from './ports';
export { collectiveDismissalProtection, dismissalProtection } from './applicability';
export type { ParameterImplementation, ParameterRulesDefinition } from './ports';
export { registerCandidateSource, registerRuleImplementation, registerRuleParameter, ruleParameters } from './registry';
export type { CandidateRequest, CandidateSource, SourceOffer } from './registry';
export { resolutionChanged, resolutionStream } from './stream';
export { resolveRuleParameter, ruleParameterReader } from './resolver';
export type { Resolution } from './resolver';
export { getCompanyPolicy, listCompanyPolicies, setCompanyPolicy } from './policies';
export type {
  CompanyPoliciesView, CompanyPolicyDetail, CompanyPolicyHistoryRow, CompanyPolicyInput, CompanyPolicyValue, CompanyPolicyView,
} from './policies';
export {
  APPLICABILITY_OUTCOMES, CLAUSE_VERSION_STATES, DECISION_STATES, DECISION_TARGETS, DECISION_TRIGGERS, PARTY_ROLES, PROPOSAL_OUTCOMES, TERM_STATUSES,
} from './domain/agreements';
export type { ApplicabilityOutcome, DecisionState, DecisionTarget, DecisionTrigger, PartyRole, ProposalOutcome, TermStatus } from './domain/agreements';
export { agreementsPort, scopeCovering } from './ports';
export type {
  AgreementInstrument, AgreementIssue, AgreementRules, ApplicabilityProposal, ApplicabilityQuestion, CoveredQuestion, ScopeLine,
} from './ports';
export {
  addAgreementScope, addClause, approveClauseVersion, draftClauseVersion, getAgreement, listAgreements, registerAgreement,
} from './agreements';
export type {
  AgreementDetail, AgreementSummary, AgreementsView, ClauseVersionInput, ClauseVersionView, ClauseView, LegalEntityChoice, PartyInput,
  RegisterAgreementInput, ScopeInput, ScopeView,
} from './agreements';
export {
  applicabilityOverview, applicabilityReadings, confirmApplicability, movementApplied, proposeApplicability, reconsiderRelationship,
  relationshipConfirmed,
} from './applicability';
export type {
  AgreementApplicability, ApplicabilityOverview, ConfirmItem, DecisionView, EstablishmentApplicability, ProposeInput, ProposeResult,
} from './applicability';
export { listIndividualAgreements, recordIndividualAgreement } from './individual';
export type { IndividualAgreementInput, IndividualAgreementView } from './individual';
export { registerRules } from './registration';
export * as rulesInputs from './inputs';
