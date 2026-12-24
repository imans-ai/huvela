/**
 * Operation group `absences` of the `time-off` area, server side (ADR 0030, ADR 0032): Absences,
 * their immutable segments and the Absence Timeline, re-exported by the area's entry point.
 *
 * - Commands (HR): `previewAbsenceChange`, `recordAbsence`, `changeAbsence`, `interruptAbsence`,
 *   `correctAbsence`, `cancelAbsence`. A write whose dates start before today carries the preview's
 *   token; one that lands in a locked period of any owner needs `huvela.time_off.backdate`.
 * - Stable reads for other areas: `awayOn(ctx, { relationshipIds, from, to })`,
 *   `treatmentAt(ctx, { relationshipId, date })`.
 * - Screens: `absences` (the specialist list), `absence`, `absencesOfPerson` (the Person
 *   Record tab).
 * - Registered with the people area by the composition: `absenceOverlay` (`people.status().away`,
 *   viewer-aware) and the Person Record tab rule `timeOffRecordTab`.
 * - Events `time-off.absence.recorded|changed|corrected|cancelled.v1` and `time-off.absence.returnRecorded.v1`.
 * - For health and safety: `recordAbsence` and `changeAbsence` take an opaque `occurrenceRef` (`{
 *   kind: 'occurrence' | 'accident_report', id }`), which `absence` returns as recorded and never
 *   resolves; a sickness corrected to a work accident is a recognised occupational nexus, published
 *   once as `time-off.absence.nexusRecognised.v1`.
 *
 * Hidden: the pack's split and treatment pinned on segments; quantities per unit; the overlap rule
 * and the pack's collision answers; superseding segments; the two-Change Timeline writes and the
 * Corrections; the preview token; access per class.
 */
export {
  cancelAbsence, changeAbsence, correctAbsence, interruptAbsence, previewAbsenceChange, recordAbsence,
} from './commands';
export type {
  AbsenceChange, AbsencePreview, AbsenceResult, CancelAbsenceInput, ChangeAbsenceInput, CorrectAbsenceInput, InterruptAbsenceInput, RecordAbsenceInput,
} from './commands';
export { absence, absenceOverlay, absenceSegmentFacts, absences, absencesOfPerson, absencesOnDate, awayOn, treatmentAt } from './reads';
export * from './handoffs';
export type { AbsenceDetail, AbsenceFilters, AbsenceListView, AbsenceRefView, AbsenceRow, AwayStretch, SegmentView, TreatmentReading, TypeName } from './reads';
export { ABSENCE_TIMELINE, absenceTimeline } from './timelines';
export { absenceKind } from './kinds';
export { absenceCancelled, absenceChanged, absenceCorrected, absenceNexusRecognised, absenceRecorded, absenceReturnRecorded } from './events';
export { TIME_OFF_TAB, registerTimeOffAbsences, timeOffRecordTab } from './registration';
export { ABSENCE_ORIGINS, ABSENCE_STATES, DAY_PARTS, OCCURRENCE_REF_KINDS } from './schema';
export type { AbsenceOrigin, AbsenceState, DayPart, OccurrenceRef, OccurrenceRefKind } from './schema';
export * as absencesInputs from './inputs';
export * from './termination';
export { absenceAccidentFacts } from './reads';
export { accidentTimeAwaySuggestions, registerAccidentFindings } from './accident-findings';
