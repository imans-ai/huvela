/**
 * Operation group `treatment` of the `worktime` area, client side, re-exported by the area's client
 * entry. Never imports `server/`.
 *
 * - Forms: `AdjustmentForm` (the worker's request for a day: a missing mark, a mark that should not
 *   count, a Justification, or Declared Time; it opens pre-filled from a finding with `prefillFor`),
 *   `ContestForm` (a Contest of a treatment or a day).
 * - `TreatmentList`: requests, Declared Time and Contests as rows, with each lens's actions.
 * - Reads and commands: `useMyTreatments`, `useAdjustmentContext`, `useTeamTreatmentQueue`,
 *   `useTreatmentRequests`; `useRequestTreatment`, `useDeclareTime`, `useContest`, the withdrawals,
 *   `useDecideTreatment`, `useAnswerContest`.
 */
export { default as AdjustmentForm } from './AdjustmentForm.vue';
export { default as ContestForm } from './ContestForm.vue';
export { default as TreatmentList } from './TreatmentList.vue';
export {
  useAdjustmentContext, useAnswerContest, useContest, useDecideTreatment, useDeclareTime, useMyTreatments, useRequestTreatment, useTeamTreatmentQueue,
  useTreatmentRequests, useWithdrawContest, useWithdrawDeclaredTime, useWithdrawTreatment,
} from './queries';
export type { ContestInput, ContestOutcome, Decision } from './queries';
export { DEVIATIONS, DISPOSITIONS, dayLabel, instantOf, prefillFor, reasonLabel, stateColor } from './types';
export type {
  AdjustmentContext, ContestTarget, ContestView, DeclaredTimeView, Deviation, Disposition, FormPrefill, OperationInput, RequestTreatmentInput,
  TreatmentLists, TreatmentRequestView,
} from './types';
