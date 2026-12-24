/**
 * Operation group `relationships/chains` of the `people` area, server side: how relationships end
 * and follow one another (ADR 0014 item 5; ADR 0015 item 5), re-exported by the area's entry point.
 *
 * - Ending: `requestTermination` (the last day worked; `ended` from the day after; a reason from
 *   the Catalog) and `requestReinstatement` (the end removed, the same relationship and
 *   Registration Number). Each drafts its Movement and submits it through the Movement engine to
 *   its Request Type (`people.termination`, `people.reinstatement`; HR by default); the engine
 *   applies it when approved, and withdraws it (`withdrawMovement`), resubmits a returned one
 *   (`submitMovement`) and cancels an applied one whose last day has not passed
 *   (`cancelMovement`).
 * - `handOverTermination`: when `journeys` registered the hand-over, the termination step opens an
 *   Offboarding Case there instead of the Movement, after the same checks.
 * - For the Offboarding Case, in process only: `proposeTermination` drafts the termination without
 *   submitting it, and `endingStates` says where ending Movements stand.
 * - Chains: `draftSuccessor` (a rehire, group transfer, succession or conversion: a new relationship
 *   for the same Person, linked to its predecessor in the Organization or named as text, a new
 *   Registration Number when confirmed), `correctChain` (the only way `recognised_service_from`
 *   changes after the hire). The pack's `validateChain` runs at draft and again at confirmation.
 * - `transferToEntity`: the origin's termination and the destination's hire, pre-filled from the
 *   origin, decided once by HR of both Legal Entities (`people.entity_transfer`, quorum all) and
 *   applied all or none; `transferPreview` shows the pre-fill. The engine's `withdrawMovement` on
 *   the origin's termination withdraws the whole transfer.
 * - Screens: `chainOf` (the chain on the Employment tab), `formerWorkers` (rehire detection),
 *   `leavingReports` (a manager's Home card), `endingOptions`. The predicate `endedOn` marks ended
 *   relationships in lists; they stay in HR populations.
 * - Due work `people.relationshipEnded` (the purpose of the personnel record ends after a future
 *   last day). The manager of a leaving report is told by the management group's
 *   `people.report_leaving`, which follows the reporting line the end closes.
 *
 * Events: none of its own. A termination and a reinstatement publish `people.movement.applied.v1`;
 * the destination of a transfer publishes `people.relationship.confirmed.v1` and its hire's
 * `people.movement.applied.v1`, the names the people spec gives and other modules subscribe to.
 *
 * Hidden: the status arithmetic around the last day; the projected end; the two Movements of a
 * transfer and their single approval; the pre-fill and what is deliberately not copied; chain
 * validation through the pack.
 */
export { endingStates, handOverTermination, proposeTermination, requestReinstatement, requestTermination } from './ending';
export type { EndingState, EndingView, ProposeTerminationInput, RequestReinstatementInput, RequestTerminationInput } from './ending';
export { correctChain, draftSuccessor } from './successors';
export type { ChainCheck, CorrectChainInput, DraftSuccessorInput, SuccessorResult } from './successors';
export { transferPreview, transferToEntity } from './transfer';
export type { TransferPreview, TransferToEntityInput, TransferView } from './transfer';
export { chainOf, endedOn, endingOptions, formerWorkers, leavingReports } from './reads';
export type { ChainChapter, ChainView, EndingEntry, EndingOptions, FormerWorker, LeavingReport } from './reads';
export { entityTransferRequest, reinstatementRequest, terminationRequest } from './request-types';
export { relationshipEndedWork } from './purpose';
export { registerRelationshipsChains } from './registration';
export { ENDING_BADGES, ENTITY_TRANSFER_REQUEST, LEAVING_REPORTS_CARD, LEAVING_WORKLIST, REINSTATEMENT_REQUEST, SUCCESSION_FILTER, TERMINATION_REQUEST } from './keys';
export { TERMINATION_REASONS } from './domain/chains';
export type { TerminationReason } from './domain/chains';
export * as chainsInputs from './inputs';
