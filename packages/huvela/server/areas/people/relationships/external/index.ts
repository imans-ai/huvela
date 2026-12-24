/**
 * Operation group `relationships/external` of the `people` area, server side: the non-employee
 * Relationship Kinds, External Parties and the Classification Review (ADR 0014 item 4), re-exported
 * by the area's entry point.
 *
 * - Contractors and external workers are drafted and confirmed through the core group's commands
 *   (`draftRelationship`, `confirmRelationship`); the guardrails sit inside its fact-group
 *   validation, Movement validation and numbering, and cannot be switched off.
 * - External Parties: `createExternalParty`, `changeExternalParty`, `archiveExternalParty`,
 *   `listExternalParties`, `getExternalParty` (`huvela.people.manage`).
 * - The Contract Coordinator: recorded on the contract terms in place of a Reporting Line;
 *   `coordinatedContracts` is the coordinator's one read (the contracts they coordinate,
 *   employment basics only); `coordinatorChoices` lists who may coordinate.
 * - The Classification Review: `openClassificationReview`, `recordClassificationReview`,
 *   `classificationReviewsOf` (`huvela.classification_review.manage`, never the coordinator).
 * - `engagementOf`: the parties of a contract, for the Employment tab's section.
 * - For other groups: `externalPartyBadge` (the Directory's one column) and `isNonEmployeeKind`.
 *   The core group's Movement validation and numbering call the pure rules of
 *   `./domain/guardrails.ts`; a non-employee kind may not manage through its traits, which the
 *   Reporting Line and the management appointments already check.
 * - Due work `people.classificationReviewDue`; worklist `relationships-external.reviews_due`.
 *
 * Hidden: how the coordinator is stored; the guardrail checks; the question set (a documented
 * default awaiting specialist validation); kind-dependent copy keys; the foreign keys from the
 * contract terms.
 */
export { archiveExternalParty, changeExternalParty, createExternalParty, getExternalParty, listExternalParties, partyChoicesForRole, partyNames } from './parties';
export type { ArchiveExternalPartyInput, ChangeExternalPartyInput, ExternalPartiesView, ExternalPartyInput, ExternalPartyView, ListExternalPartiesInput } from './parties';
export { coordinatedContracts, coordinatorChoices } from './coordinator';
export type { CoordinatedContract, CoordinatedContractsView, CoordinatorChoice } from './coordinator';
export { CLASSIFICATION_REVIEW_PERMISSION, classificationReviewsOf, openClassificationReview, recordClassificationReview } from './reviews';
export type { ClassificationReviewView, ClassificationReviewsView, OpenClassificationReviewInput, RecordClassificationReviewInput } from './reviews';
export { engagementOf } from './engagement';
export type { EngagementView } from './engagement';
export { externalPartyBadge } from './directory';
export { NON_EMPLOYEE_KINDS, isNonEmployeeKind } from './domain/guardrails';
export type { NonEmployeeKind } from './domain/guardrails';
export { EXTERNAL_PARTY_ROLES, EXTERNAL_PARTY_TYPES } from './domain/parties';
export type { ExternalPartyRole, ExternalPartyType } from './domain/parties';
export { CLASSIFICATION_QUESTIONS, QUESTION_SET_VERSION, REVIEW_OUTCOMES } from './domain/classification';
export type { ReviewOutcome, ReviewState } from './domain/classification';
export { classificationReviewDueWork } from './work';
export { classificationReviewKind, externalPartyKind } from './kinds';
export { EXTERNAL_PARTY_FILTER, REVIEWS_DUE } from './list';
export { registerRelationshipsExternal } from './registration';
export * as relationshipsExternalInputs from './inputs';
