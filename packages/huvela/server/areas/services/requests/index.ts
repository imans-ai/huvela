/**
 * Operation group `requests` of the `services` area, server side (ADR 0091, ADR 0092, ADR 0093, ADR
 * 0095): Service Requests. Re-exported by the area's entry point.
 *
 * - Opening: `submit(ctx, { serviceKey, relationshipId?, answers, subjectRelationshipId?,
 *   onBehalfOfRelationshipId?, channel? })` → `{ id, protocol, expectedBy, state }`;
 *   `saveDraft(ctx, { serviceKey, relationshipId?, answers })`; `serviceForm(ctx, { key })`.
 * - The two lenses: `myRequest(ctx, { id })` (the requester, and a subject the version lets see it)
 *   and `deskRequest(ctx, { id })` (a Desk Agent with both keys and no conflict).
 * - Lists under the same rule: `myServiceRequests` (the request source `services.requests` of My
 *   requests) and `deskRequests(ctx, { view: 'open' | 'to_tell' })`.
 * - Working on it: `reply(ctx, { id, lens, body })`, `askRequester`, `addNote`, `hold`, `resume`,
 *   `resolve(ctx, { id, code, body })`, `cancel(ctx, { id, lens, reason? })`,
 *   `recordDelivery(ctx, { id, messageId, method, outcome })`.
 * - Who works on it: `claim(ctx, { id })` (a Desk Agent who reads it takes an unassigned one) and
 *   `assign(ctx, { id, personId })` (a Desk Lead gives it to an agent who could read it).
 * - Routing: `setRouting(ctx, { serviceKey, rules })` and `serviceRouting(ctx, {})`, under
 *   `huvela.services.configure`; a new request goes to the first rule that holds, else the
 *   Service's default Desk, and is flagged as a routing gap when nobody there could read it.
 * - `registerRequests()`: what the group registers at boot.
 *
 * Hidden: the two keys and the conflict check on every path; routing and the gap flag; version pinning; the Protocol Number
 * series; the questionnaire Collection the answers go to; the approval and its effect; the state
 * machine; delivery in the app and To tell; neutral notifications; restricted payloads.
 */
export { SERVICE_APPROVAL, serviceApprovalType } from './approval';
export {
  AGENT_HOLD_REASONS, AGENT_RESOLUTION_CODES, ASSISTED_CHANNELS, DELIVERY_METHODS, DELIVERY_OUTCOMES, HOLD_REASONS, MAX_BODY, RECORDED_METHODS, REQUEST_ORIGINS,
  REQUEST_STATES as SERVICE_REQUEST_STATES, RESOLUTION_CODES,
} from './domain/lifecycle';
export type {
  AssistedChannel, DeliveryMethod, DeliveryOutcome, HoldReason, RequestOrigin, RequestState as ServiceRequestState, RequesterState, ResolutionCode,
} from './domain/lifecycle';
export { assign, claim } from './assignment';
export { addNote, askRequester, cancel, hold, recordDelivery, reply, resolve, resume } from './handling';
export { SELF_SERVICE_CAPABILITY, kioskInputs, servicesKiosk } from './kiosk';
export type { Lens, RequestResult } from './handling';
export { DESK_LIST_LIMIT, DESK_VIEWS, deskRequest, deskRequests, myRequest, myServiceRequests } from './lenses';
export type { AnswerView, DeskMessageView, DeskRequestDetail, DeskRequestRow, DeskView as DeskListView, MessageView, MyRequestDetail, PartyView } from './lenses';
export { protocolSeries, requestKind } from './kinds';
export { replyPostedType, requestReceivedType, requestResolvedType, waitingForYouType } from './notices';
export { requestCancelled, requestResolved, requestSubmitted } from './events';
export { MAX_ROUTING_RULES } from './domain/routing';
export type { RoutingCondition } from './domain/routing';
export { serviceRouting, setRouting } from './routing';
export type { RoutingPlaces, RoutingRuleView, ServiceRoutingView, SetRoutingInput } from './routing';
export { followUp, intakeServices, saveDraft, serviceForm, submit } from './submit';
export { rate, reopen, setPriority } from './resolution';
export { serviceLevelSettings, setDeskLevelSettings, setServiceLevelSettings } from './level-settings';
export type { DraftInput, DraftView, IntakeServiceView, ServiceFormView, SubmitInput, SubmitResult } from './submit';
export { registerRequests } from './registration';
export * as requestsInputs from './inputs';
export { markDuplicate, transfer, withhold } from './changes';
export { askOpinion } from './opinions';
export { type EthicsReferralResult, referToEthics } from './ethics';
export { requestReferred, requestTransferred } from './events';
export { documentIssued } from './events';
export { issueDocument, type IssueDocumentInput, type IssuedLetterView, type LetterIssuerInput, setLetterIssuer } from './letters';
export type { RequestAttachmentInput, RequestAttachmentView } from './attachments';
export { requestRetention, trackEndedServiceRequests } from './privacy';
export { draftExpire, expireDrafts } from './draft-work';
export { catchUpServicesRetention } from './retention-maintenance';
