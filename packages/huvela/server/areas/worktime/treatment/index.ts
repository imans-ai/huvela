/**
 * Operation group `treatment` of the `worktime` area, server side (ADR 0041), re-exported by the
 * area's entry point.
 *
 * - Commands: `requestTreatment` (include, disregard, pair and Justifications of a day; a draft or
 *   submitted), `withdrawTreatment`, `decideTreatment` (a queue's shortcut to the approvals kernel's
 *   decision), `justifyInBulk`; `declareTime`, `withdrawDeclaredTime`; `contest`, `answerContest`,
 *   `withdrawContest`. The worker and the manager write under the area's own capability
 *   `huvela.time.request`; a time specialist under `huvela.time.treat` through a Grant.
 * - Routes (in code; an Organization may publish variants): the worker's request to the line
 *   manager, the manager's to a time specialist; HR's operations apply at once with a reason,
 *   except a `disregard` of an original punch, which goes to a second holder (Request Types
 *   `worktime.treatment` and `worktime.declared_time`). An approval of a day whose inputs changed
 *   since the request becomes `needs_revision`.
 * - Lens reads: `myTreatments`, `adjustmentContext` (the worker), `teamTreatmentQueue` (the
 *   manager), `treatmentRequests` (a time specialist).
 * - Stable reads for the other groups: `treatmentInputs` (what the calculation applies),
 *   `openTreatmentItems` (what blocks closing); `openContest` for the closing group's Contest of a
 *   statement.
 * - Wiring: `registerTreatment`, and for the `results` group's registries `treatmentEffectsSource`
 *   (applied treatment and requests that wait, read by the calculation) and `contestFindings`
 *   (`open_contest`).
 * - Also: the Watched Streams `worktime.treatment` and `worktime.declared_time` (every applied write
 *   is reported to them, so a closed Time Sheet gets a Period Impact), the events
 *   `worktime.treatment.applied.v1`, `worktime.declaredTime.applied.v1`,
 *   `worktime.contest.resolved.v1`, and the Catalog `worktime.justification_reason`.
 *
 * Hidden: who is acting (worker, manager, specialist) and the route that follows, superseding, the
 * basis fingerprint, the second holder of a `disregard`, the dirty marks that make the calculation
 * read a changed day again, the reports to the `periods` kernel, the notices. Never offered:
 * editing or deleting a punch, an inclusion shown as an original, deciding one's own request, a
 * whole day without marks treated as an absence here (time off's `classifyGap`).
 */
export { decideTreatment, justifyInBulk, requestTreatment, withdrawTreatment } from './requests';
export type { BulkJustificationInput, RequestTreatmentInput } from './requests';
export { declareTime, withdrawDeclaredTime } from './declared';
export type { DeclareTimeInput } from './declared';
export { answerContest, contest, openContest, withdrawContest } from './contests';
export type { OpenContestInput } from './contests';
export {
  adjustmentContext, myTreatments, openTreatmentItems, teamTreatmentQueue, treatmentInputs, treatmentRequests,
} from './reads';
export type {
  AdjustmentContext, AdjustmentMark, AdjustmentReason, AppliedDeclaredTime, AppliedJustification, DisregardedMark, IncludedMark,
  OpenTreatmentItem, PairingHint, RequestFilters, TreatmentInputs, TreatmentLists,
} from './reads';
export type { ContestView, DeclaredTimeView, JustificationView, OperationView, TreatmentRequestView } from './views';
export { contestResolved, declaredTimeApplied, treatmentApplied } from './events';
export { contestKind, declaredTimeKind, declaredTimeStream, justificationKind, treatmentRequestKind, treatmentStream } from './kinds';
export { justificationReason } from './catalogs';
export { DECLARED_TIME_TYPE, TREATMENT_TYPE } from './request-types';
export { REQUEST_CAPABILITY } from './shared';
export {
  CONTEST_STATES, CONTEST_TARGETS, DECLARED_STATES, DEVIATIONS, DISPOSITIONS, OPERATION_KINDS, TREATMENT_ORIGINS, TREATMENT_STATES,
} from './schema';
export type { ContestState, ContestTarget, DeclaredState, Deviation as JustifiedDeviation, Disposition, OperationKind, TreatmentOrigin, TreatmentState } from './schema';
export { contestFindings, treatmentEffectsSource } from './sources';
export { registerTreatment } from './registration';
export * as treatmentInputSchemas from './inputs';
