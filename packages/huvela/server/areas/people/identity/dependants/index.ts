/**
 * Operation group `identity/dependants` of the `people` area, server side: Dependants and Dependant
 * Designations, re-exported by the area's entry point.
 *
 * - Dependants: `saveDependant` (HR), `proposeDependant` and `withdrawDependantProposal` (the
 *   person, decided through an Approval Case), `disposeDependant` (one proposed for disposal).
 * - Designations: `designate`, `endDesignation`, `cancelDesignation` (HR), `proposeDesignation`
 *   and `withdrawDesignationProposal` (the person), `addDesignationEvidence` (either). A save
 *   returns the exclusive-purpose warning when another Person claims the same human.
 * - Reads: `dependantsOf` (the Person Record's Dependants tab), `myDependants` (For me › My
 *   record), `dependantsForDisposal` (no Designation for 90 days).
 * - The `people.designationPurposes` port (`defineDesignationPurpose`,
 *   `registerDesignationPurpose`, in `ports.ts`); the demonstration purpose
 *   `people.demo_school_support`, on demo Organizations only.
 * - Event `people.designation.changed.v1` (`designationChanged`); due work
 *   `people.designationEvidenceDue`; worklists `identity-dependants.evidence_due` and
 *   `identity-dependants.disposal`.
 *
 * Hidden: the single shape of Designations and the registered owners' rules, the minor marker, the
 * exclusive-purpose check (it never names the other Person), the 90-day disposal proposal and the
 * retention as the longest among a Dependant's Designations, the request types and their route,
 * evidence as Documents. A Dependant is never a Person: never in search, deduplication, merge or
 * the Directory.
 */
export { disposeDependant, insertActiveDependant, proposeDependant, saveDependant, withdrawDependantProposal } from './dependants';
export type { DependantValues, ProposeDependantInput, SaveDependantInput } from './dependants';
export {
  addDesignationEvidence, cancelDesignation, designate, endDesignation, insertActiveDesignation, proposeDesignation, withdrawDesignationProposal,
} from './designations';
export type { DesignateInput, DesignationResult, DesignationValues, DesignationWarning } from './designations';
export { activeDesignation, activeDesignationFacts, dependantsForDisposal, dependantsOf, myDependants } from './reads';
export type { DependantView, DependantsView, DesignationView, DisposalCandidate, PurposeOption, ScopeOption } from './reads';
export {
  DEFAULT_AGE_OF_MAJORITY, UNDESIGNATED_DISPOSAL_DAYS, dependantDisposal, dependantRetention, evidenceStatus, exclusiveConflicts, isMinor, nextEvidenceDue,
  sameHuman, validityOn as designationValidityOn,
} from './domain/dependants';
export { DEMO_PURPOSE, demoPurpose } from './purposes';
export { designationChanged } from './events';
export { designationEvidenceDueWork } from './work';
export { DISPOSAL_PROPOSED, EVIDENCE_DUE } from './list';
export { DEPENDANT_PROPOSAL, DESIGNATION_PROPOSAL, dependantKind, designationKind } from './kinds';
export { dependantProposalType, designationProposalType } from './proposals';
export { DEPENDANTS_TAB, registerDependants } from './registration';
export { DESIGNATION_SCOPES, DESIGNATION_STATES, PROPOSAL_STATES } from './schema';
export type { DesignationScope, DesignationState, ProposalState } from './schema';
export * as dependantsInputs from './inputs';
