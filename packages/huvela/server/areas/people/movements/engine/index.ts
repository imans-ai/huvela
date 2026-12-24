/**
 * Operation group `movements/engine` of the `people` area, server side: the Movement engine (ADR
 * 0015 items 2 to 4), re-exported by the area's entry point.
 *
 * - Commands: `proposeMovement` (create or revise a draft; returns validation, before and after per
 *   fact group with each field named and its values in words, the pack review, whether it is
 *   retroactive and who would decide it), `submitMovement` (opens its Approval Case),
 *   `withdrawMovement`, `cancelMovement` (an applied future Movement), `correctMovement` (drafts a
 *   Correction Movement of an applied past one).
 * - Queries: `listMovements` (specialists), `myMovementRequests` ("My requests"), `movementDetail`
 *   (the Movement page: review, Documents, Acceptances, Corrections, actions), `movementStart` (what the
 *   form starts from: the groups a type may change and what they hold), `movementConsequence` (the
 *   form's consequence panel: validation, before and after per fact group, the pack's warnings
 *   and readiness, the closed periods a retroactive one touches and who would decide it; writes
 *   nothing).
 * - Request Types `people.hire`, `people.job_change`, `people.transfer`, `people.pay_change`,
 *   `people.reporting_change`, `people.contract_change` and `people.correction_movement`, each with a
 *   one-stage HR default route; the shipped optional variants are published retired as defaults (a
 *   transfer's asks the receiving Unit Head: of the `destinationUnit` fact, on the effective date).
 * - For a Movement Batch: `reviewProposal` (a proposal's whole validation, writing nothing) and
 *   `applyApproved` (the apply path of an approved Movement whose case is the batch's). A Movement
 *   of a batch is revised, submitted and withdrawn only through its batch.
 * - `registerMovementWarningSource({ key, appliesTo, order?, warnings(ctx, proposal) })`: another
 *   area adds warnings to the Movements of some types while they are proposed (the form's
 *   consequence panel, the draft's findings); they are findings of severity `warning` and never
 *   stop a submission. The form's panel for the same types (career's readiness) is a client
 *   contribution, `registerMovementPanel` in `app/areas/people/frames`.
 * - Hooks of other areas (ADR 0175), registered from their composition files and never authorities:
 *   `registerMovementReview(area, fn)` (an advisory review of the whole proposal; its warnings show
 *   on the proposal and never block) and `registerMovementGuard(type, fn)` (a precondition of a
 *   type; a refusal is an error finding that stops submission; not run for a Correction or an
 *   Import Run). A proposal may name its `origin` (`{ area, ref }`), stored and returned; the
 *   termination's Request Type exports `modality`, `initiator` and `protection`.
 * - Event `people.movement.cancelled.v1`; Notifications `people.movement_applied` (to the person)
 *   and `people.movement_stale` (to the requester).
 * - Movements decided elsewhere (ADR 0175, ADR 0082): `authorizeMovement` (a Movement created
 *   `authorized` from a Movement Authority another record holds, verified by its kind),
 *   `applyAuthorized` (the release: the authority again, the stale check, the pack's review, the
 *   Acceptances, the write; idempotent), `withdrawAuthorized`, and the due work
 *   `people.movementAuthorityExpiry` for an authority left unused. `registerAuthorityKind`
 *   (composition only) with `authorityPayloadHash` for verifiers; the kind `people.movement_case`
 *   (`movementCaseAuthority`): `submitMovement` with `authorizeOnApproval` makes a termination's
 *   own Approval Case its authority. Event `people.movementAuthority.ended.v1`.
 *
 * Hidden: the order the warning sources are asked in, and that a refusing one adds nothing; the
 * lifecycle (`draft → pending → [authorized →] applied | rejected | withdrawn`, `cancelled`, `stale`);
 * applying as the approved case's effect, in the deciding transaction; the based-on check; that
 * nothing runs on the effective date; the Documents and Acceptances a Movement generates and waits
 * for; the facts the routes use; who may start which type.
 */
export { cancelMovement, correctMovement, movementConsequence, movementStart, proposeMovement, reviewProposal, submitMovement, withdrawMovement } from './engine';
export { applyApproved } from './apply';
export type {
  CancelMovementInput, CorrectMovementInput, MovementConsequence, MovementStart, MovementStartGroup, PeriodImpactPreview, ProposeMovementInput, SubmitMovementInput,
  WithdrawMovementInput,
} from './engine';
export { listMovements, movementDetail, myMovementRequests } from './reads';
export type { ListMovementsInput, MovementActions, MovementList, MovementListItem, MovementPage } from './reads';
export type { MovementDetail, MovementGroupView, MovementSummary, PreviewEntry } from './views';
export type { PreviewWord } from './words';
export { correctionRequestType, movementRequestTypes, SHIPPED_VARIANTS } from './request-types';
export { movementAuthorityEnded, movementCancelled } from './events';
export { applyAuthorized, authorizeMovement, withdrawAuthorized } from './authority';
export type { ApplyAuthorizedInput, AuthorizeMovementInput, AuthorizedMovementView, WithdrawAuthorizedInput } from './authority';
export { DEFAULT_VALID_FOR_DAYS, registerAuthorityKind } from './authority-kinds';
export type { AuthorityKind } from './authority-kinds';
export { MOVEMENT_CASE_KIND, MOVEMENT_CASE_TYPES, authorityExpiryWork, authorityPayloadHash } from './authority-store';
export { movementCaseAuthority } from './movement-case';
export { AUTHORITY_STATES, AUTHORIZABLE_TYPES, NOTICE_REGIMES, canonicalPayload, coveredPayload } from './domain/authority';
export type { AuthorityFinding, AuthorityState, AuthorizedPayload, NoticeRegime, TerminationInvariants } from './domain/authority';
export { movementAppliedNotice, movementStaleNotice } from './notices';
export { MANAGER_TYPES, PROPOSABLE_TYPES } from './domain/lifecycle';
export { registerMovementsEngine } from './registration';
export { movementWarningSources, registerMovementWarningSource } from './ports';
export type { MovementProposal, MovementWarning, MovementWarningSource } from './ports';
export { registerMovementGuard, registerMovementReview } from './hooks';
export type { MovementGuard, MovementRefusal, MovementReviewer, MovementReviewWarning, ProposedMovement } from './hooks';
export { TERMINATION_FACTS } from './request-types';
export { PROTECTION_OUTCOMES, TERMINATION_INITIATORS, TERMINATION_MODALITIES } from '../../relationships/core/domain/movement-types';
export type { MovementOrigin, ProtectionOutcome, TerminationFacts, TerminationInitiator, TerminationModality } from '../../relationships/core/domain/movement-types';
export * as movementsInputs from './inputs';
