/**
 * Operation group `work-access` of the `assets` area, server side (ADR 0084, ADR 0085): Work Access
 * as a record. Re-exported by the area's entry point.
 *
 * - Resources: `saveWorkResource`, `workResources`.
 * - Access: `requestAccess` (Request Type `assets.access_request` for the line manager, the
 *   resource owner through `decideAccessAsOwner`), `activate` (refused when not Cleared to Start),
 *   `requestRemoval` (for an instant), `confirmRemoval`, `reportRemovalFailed`, `claimAccess`.
 * - Reviews: `answerReview`; due work opens them and escalates them; silence never removes access.
 * - Reads: `accessQueue`, `workAccessOf`, `reviewsDue`, `myWorkAccess`.
 * - Ports: `WorkAccessProvisioner` with the built-in `manual` provider, `registerStartClearance`.
 * - For the `journeys` area: `workAccessJourneyActions` (`assets.provide_work_access`,
 *   `assets.revoke_work_access`) and `workAccessHoldingsSource`.
 * - Events `assets.workAccess.activated.v1`, `assets.workAccess.removed.v1`,
 *   `assets.workAccess.removalFailed.v1`; due work `assets.removalDue`, `assets.accessReviewDue`,
 *   `assets.accessReviewEscalation`.
 *
 * Hidden: requested versus confirmed removal, approvals per resource, the manual provider, shared
 * accounts across relationships, review scheduling and escalation. Never stored: a credential.
 */
export { saveWorkResource, workResources } from './resources';
export type { SaveWorkResourceInput, WorkResourceView } from './resources';
export {
  ACCESS_REQUEST_TYPE, accessRequestType, activate, claimAccess, confirmRemoval, decideAsOwner, reportRemovalFailed, requestAccess, requestRemoval,
} from './records';
export type { RequestAccessInput } from './records';
export { answerReview } from './reviews';
export type { AnswerReviewInput } from './reviews';
export { accessQueue, myWorkAccess, ownerApprovalsDue, reviewsDue, workAccessOf } from './reads';
export type { AccessQueue, ReviewView, WorkAccessView } from './reads';
export { workAccessHoldingsSource, workAccessJourneyActions } from './journeys';
export { workAccessActivated, workAccessRemovalFailed, workAccessRemoved } from './events';
export { accessReviewDueWork, accessReviewEscalationWork, removalDueWork } from './work-kinds';
export { accessRequestOwner, accessReviewOwner, registerWorkAccess } from './registration';
export { APPROVALS, OWNER_APPROVALS, REVIEW_STATES, WORK_ACCESS_STATES } from './domain/model';
export type { Approval, OwnerApproval, ResourceLevel, ReviewState, WorkAccessState } from './domain/model';
export * as workAccessInputs from './inputs';
