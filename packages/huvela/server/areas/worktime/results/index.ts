/**
 * Operation group `results` of the `worktime` area, server side (ADR 0042): the core stages, the
 * classification seam, stored Day and Period Results with what they pinned, dirty marks and
 * recomputation, findings and their acknowledgements, the lens queries. Re-exported by the area's
 * entry point.
 *
 * - Lens queries (through the access kernel): `myDays`, `myDay`, `myAttention`, `myStatement` (the
 *   worker); `teamBoard`, `teamAttention`, `reportDay`, `reportStatement` (the manager, current
 *   reports); `exceptions`, `dayResult` (the time specialist). The statement is the provisional
 *   Time Statement of any calendar month.
 * - Command: `acknowledgeFindings` (the manager under `huvela.time.acknowledge`, a specialist under
 *   `huvela.time.treat`), including "no absence" for a day without marks.
 * - Overtime Authorisations: `requestOvertime` and `withdrawOvertime` under
 *   `huvela.overtime.request`, decided by the line manager through
 *   `worktime.overtime_authorisation`; `overtimeAuthorisations` through the three lenses. Overtime
 *   outside an approved one is the warning `unauthorised_overtime` where
 *   `worktime.overtime_authorisation_required` holds.
 * - For the other groups of the area, inside their own commands: `computeResults` (fresh results,
 *   never stored), `recompute` (compute and store) and `markDirty` (an input changed).
 * - Wiring: `registerResults` (the port, the capability, the `worktime.recompute` due work and the
 *   reactions to punches, attributions, Movements, calendar days and Rule Parameter sources).
 * - Ports (in `ports.ts`): the `worktime.classification` Country Pack port and the registries the
 *   treatment, bank and closing groups fill.
 *
 * Hidden: attribution to Operational Days, pairing, the dependency window, the inputs hash, the
 * look-back for neighbours, completeness and the acquisition grace, how findings are keyed and
 * fingerprinted, voiding acknowledgements whose marks changed, never rewriting a pinned day.
 */
export { ACQUISITION_GRACE_SECONDS, UNJUSTIFIED_REASON_CLASS, computeResults, weekStart } from './compute';
export type { ComputeResult, ComputedDay, ComputedWeek } from './compute';
export { DIRTY_CAUSES, dependencyWindow, markDirty, recomputeWork } from './dirty';
export { acknowledgeAttendanceGap, attendanceFindings, attendanceHours } from './lenses';
export type { DirtyCause } from './dirty';
export {
  ACKNOWLEDGE_CAPABILITY, LENSES, MAX_LENS_DAYS, NO_ABSENCE_FINDING, PRESENCE, acknowledgeFindings, dayResult, exceptions, myAttention, myDay, myDays,
  myStatement, presenceOf, reportDay, reportStatement, teamAttention, teamBoard,
} from './lenses';
export type {
  AcknowledgeItem, AttentionRow, BoardRow, DayView, FindingView, Lens, MyDaysView, Presence, StatementView, StatementWeek, TeamBoardView,
} from './lenses';
export { drainDirtyMarks, recompute } from './store';
export {
  MAX_AUTHORISATION_DAYS, MAX_AUTHORISED_SECONDS, OVERTIME_CAPABILITY, OVERTIME_REQUEST_TYPE, overtimeAuthorisations, overtimeKind, overtimeRequestType, requestOvertime,
  withdrawOvertime, writeOvertimeRequest,
} from './overtime';
export type { OvertimeView, RequestOvertimeInput } from './overtime';
export { AUTHORISATION_STATES } from './schema';
export type { AuthorisationState } from './schema';
export { registerResults } from './registration';
export {
  CORE_FINDINGS, DEFAULT_SEVERITY, NO_TREATMENT, OVERLAY_KINDS, PARTITION_KINDS, QUANTITY_KINDS, classificationPort, registerFindingContributor,
  registerOvertimeDestination, registerTreatmentSource,
} from './ports';
export type {
  ClassificationPort, Comparison, DayClassification, DayContent, DayInput, DaySummary, Deviation, Finding, FindingContributor, Manifest, Mark, Neighbours,
  OvertimeDestination, ParameterPin, PeriodClassification, PeriodInput, Quantities, Severity, Slice, ToleranceOutcome, TreatmentEffects, TreatmentSource,
  WorkedSource,
} from './ports';
export * as resultsInputs from './inputs';
export { closedPeriodCoverage, closedPeriodFacts, closedPeriodThrough } from './analytics';
export { CLOSED_PERIOD_IMPORT_KIND, CLOSED_PERIOD_SOURCE, closedPeriodResultsSheet } from './closed-period-import';
export { readResultSettings, registerAcquisitionReviewDeadline, resultSettingsInput, saveWorktimeResultSettings, worktimeResultSettings } from './settings';
