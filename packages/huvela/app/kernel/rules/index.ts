/**
 * Client entry point of the `rules` kernel module: Company Policies and where a Rule Parameter's
 * value comes from (ADR 0005). Never imports `server/` (ADR 0010); the response types in `./types`
 * mirror the routes under `/api/huvela/ui/rules/`.
 *
 * - Reads: `useCompanyPolicies`, `useCompanyPolicy(id)`, `useRuleResolution({ parameter,
 *   relationshipId, date })`.
 * - Changes: `useSetCompanyPolicy()`, behind `CompanyPolicyForm` (a new policy or a new version).
 * - `RuleProvenance`: the outcome and the value as a layer ladder (statutory floor, Collective
 *   Agreement, Company Policy, individual agreement), the winning layer marked by position and
 *   label, the improvement over the floor in words, and every candidate with its basis, pin and
 *   limits. Any screen that shows a resolved value (the Person Record, a payslip explanation)
 *   renders it with a `Resolution`. Its pure part is `ladder(resolution)` (`./ladder`).
 * - Collective Agreements: reads `useAgreements`, `useAgreement(id)`, `useApplicability({
 *   agreementId? })`, `useIndividualAgreements`; commands behind `AgreementForm`, `ClauseForm`,
 *   `ScopeForm`, `DecisionForm`, plus `useApproveClauseVersion`, `useProposeApplicability` and
 *   `useConfirmApplicability` (bulk confirmation of proposals).
 * - Applicability as a grid: `applicabilityGrid(overview)` gives Establishments as rows, agreements
 *   as columns and a state for every cell (`./applicability-grid`), drawn with the visual kernel's
 *   `HeatGrid`; `ApplicabilityBasis` is one cell opened, with "Decide".
 */
export { useCompanyPolicies, useCompanyPolicy, useRuleResolution, useSetCompanyPolicy } from './queries';
export { fractionToPercent, percentToFraction, statusColor, valueCopy } from './types';
export type {
  Candidate, CompanyPolicies, CompanyPolicyDetail, CompanyPolicyHistoryRow, CompanyPolicyRow, FloorCheck, Resolution, ResolutionStatus,
  RuleParameter, RuleUnit, RuleValue,
} from './types';
export { default as CompanyPolicyForm } from './CompanyPolicyForm.vue';
export { default as RuleProvenance } from './RuleProvenance.vue';
export {
  useAgreement, useAgreements, useApplicability, useApproveClauseVersion, useConfirmApplicability, useIndividualAgreements, useProposeApplicability,
} from './agreements-queries';
export { decisionColor, decisionLabelKey, termColor, waitingDecisions } from './agreements-types';
export type {
  AgreementApplicability, AgreementDetail, AgreementSummary, AgreementsView, ApplicabilityOverview, ClauseVersionView, ClauseView, DecisionView,
  EstablishmentApplicability, IndividualAgreementView,
} from './agreements-types';
export { default as AgreementForm } from './AgreementForm.vue';
export { default as ApplicabilityBasis } from './ApplicabilityBasis.vue';
export { default as ClauseForm } from './ClauseForm.vue';
export { default as DecisionForm } from './DecisionForm.vue';
export { default as ScopeForm } from './ScopeForm.vue';
export { APPLICABILITY_CELL_ICONS, APPLICABILITY_CELL_STATES, applicabilityGrid, cellHash, cellState, gridCell, parseCellHash } from './applicability-grid';
export type { ApplicabilityCell, ApplicabilityCellState, ApplicabilityColumn, ApplicabilityGrid, ApplicabilityRow } from './applicability-grid';
export { LADDER_LAYERS, ladder } from './ladder';
export type { Ladder, LadderExplanation, LadderLayer, LadderStep } from './ladder';
