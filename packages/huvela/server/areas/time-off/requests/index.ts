/**
 * Operation group `requests` of the `time-off` area, server side (ADR 0030), re-exported by the
 * area's entry point.
 *
 * - Commands: `draftRequest` (with `submit` for the one-tap path), `updateRequest`, `submitRequest`,
 *   `withdrawRequest`, `cancelRequest` (approved, not started), `giveNotice` (a protected type: no
 *   Approval Case). Approval is the registered effect of the case (`time-off.request`).
 * - Lenses: `myTimeOff`, `previewRequest`, `requestDetail`, `teamTimeOff`, `coverage`.
 * - Events `time-off.request.submitted|resolved|withdrawn|cancelled.v1`; notifications
 *   `time-off.request_decided`, `time-off.request_for_you`, `time-off.team_member_away`.
 *
 * Hidden: who is acting and under which capability; counting in the type's unit; collisions; the
 * reservation and its consumption; the Approval Case and its revision; writing the Absences through
 * the core in the deciding transaction; per-viewer visibility of the type.
 */
export { cancelRequest, draftRequest, giveNotice, submitRequest, updateRequest, withdrawRequest } from './requests';
export type { RequestInput, RequestResult } from './requests';
export { coverage, myTimeOff, previewRequest, requestDetail, teamTimeOff } from './reads';
export type {
  AbsenceItem, CoverageEntry, MyRelationshipTimeOff, MyTimeOffView, RequestDetailView, RequestPreview, RequestSummary, RequestableType, TeamAwayItem,
  TeamMember, TeamRequestItem, TeamTimeOffView,
} from './reads';
export { TIME_OFF_REQUEST_TYPE, timeOffRequestType } from './request-type';
export { registerRequests } from './registration';
export { requestCancelled, requestResolved, requestSubmitted, requestWithdrawn } from './events';
export { requestDecidedType, requestForYouType, teamMemberAwayType } from './notices';
export { REQUEST_KINDS, REQUEST_STATES } from './domain/lifecycle';
export type { RequestKind, RequestState } from './domain/lifecycle';
export * as requestsInputs from './inputs';
export * from './changes';
export { readReachSettings, reachSettingsInput, saveTimeOffReachSettings, timeOffReachSettings } from './reach';
