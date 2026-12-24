/**
 * Operation group `requirements/documents` of the `people` area, server side: document policies,
 * requirements and the review of uploads, re-exported by the area's entry point.
 *
 * - Commands: `saveDocumentPolicy` (one per type of the `documents` kernel's Catalog),
 *   `saveDocumentRequirement` (the Organization's own requirement, or "held outside Huvela" with a
 *   reason on a pack one, never dropping it), `reviewDocument` (accept or reject an upload with a
 *   reason), `requestMissingDocuments` (HR asks for everything still missing).
 * - Reads: `documentRequirements(ctx, { relationshipId, date })` (the stable read, evaluated at read
 *   time) and `evaluateRequirements` (batched, for the completeness group); for screens,
 *   `documentPolicies`, `documentRequirementRules` (People settings), `requirementsOf` (the
 *   Documents tab and "My record") and `reviewQueue`.
 * - Registered: the upload guard that refuses a type the pack forbids and one that needs a
 *   justification without one; the HR alert `people.document_missing`; the due work
 *   `people.documentRenewal`; the reaction to `people.relationship.confirmed.v1` that opens the
 *   requests (each with a Task for the person) asked at confirmation and before the start.
 *
 * Hidden: predicate evaluation; triggers and lead times; the link between requirement, request,
 * Task and upload; where pack and Organization requirements merge; the difference between present,
 * verified and in force. Never exposed: a request or alert addressed to the line manager; a way to
 * drop a pack requirement; free expressions in predicates; extraction of data from documents.
 */
export { documentPolicies, saveDocumentPolicy } from './policies';
export type { PoliciesView, PolicyView, SaveDocumentPolicyInput, TypeRestriction } from './policies';
export { documentRequirementRules, saveDocumentRequirement } from './requirements';
export type { OwnRequirementInput, PackMarkInput, RequirementRuleView, RequirementRulesView, SaveDocumentRequirementInput } from './requirements';
export { documentRequirements, evaluateRequirements, requirementsOf } from './evaluation';
export type { Evaluated, OpenRequest, PersonRequirementsView, RelationshipRequirements, RequirementStatus } from './evaluation';
export { REVIEW_DECISIONS, reviewDocument, reviewQueue } from './review';
export type { ReviewDecision, ReviewDocumentInput, ReviewItem, ReviewQueue } from './review';
export { DOCUMENTS_TAB, HR_PROFILE, documentMissingType, documentRenewalWork, requestMissingDocuments } from './raise';
export { PENDING_REVIEW } from './list';
export { registerRequirementsDocuments } from './registration';
export { useGenericRequirements } from './serving';
export { documentRequirementKind, documentTypePolicyKind } from './kinds';
export { REQUIREMENT_STATES } from './domain/rules';
export type { RequirementState } from './domain/rules';
export * as requirementsInputs from './inputs';
