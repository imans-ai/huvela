/**
 * Operation group `requests` of the `time-off` area, client side: the For me and My team pieces of
 * time off, re-exported by the area's client entry (`app/areas/time-off/index.ts`). Never imports
 * `server/`; `./types` mirrors the routes under `/api/huvela/ui/time-off/`.
 *
 * - Reads: `useMyTimeOff`, `useTeamTimeOff`, `useTimeOffRequest`.
 * - Commands: `useWithdrawRequest`, `useCancelRequest` (the form uses the others itself).
 * - Components: `RequestForm` (request or notice, with the live check), `RequestList`, `AbsenceList`,
 *   `TeamTimeline`, `CoveragePanel`.
 */
export { useCancelRequest, useMyTimeOff, useTeamTimeOff, useTimeOffRequest, useWithdrawRequest } from './queries';
export { groupByDay, stateColor } from './forms';
export type {
  AbsenceItem, CoverageEntry, MyRelationshipTimeOff, MyTimeOffView, RequestDetailView, RequestResult, RequestState, RequestSummary, RequestableType,
  TeamAwayItem, TeamRequestItem, TeamTimeOffView,
} from './types';
export { default as RequestForm } from './RequestForm.vue';
export { default as RequestList } from './RequestList.vue';
export { default as AbsenceList } from './AbsenceList.vue';
export { default as TeamTimeline } from './TeamTimeline.vue';
export { default as CoveragePanel } from './CoveragePanel.vue';
export * from './changes';
