/**
 * Operation group `arrangements` of the `worktime` area, server side: Work Schedules, Shift
 * Templates, Crews, the Working-time Arrangement and the Expected Day. Re-exported by the area's
 * entry point.
 *
 * - Commands: `saveShiftTemplate`, `saveSchedule`, `saveCrew` (Organization settings; a content
 *   change adds an immutable version). The Arrangement is written only by Movements through the
 *   `worktime.arrangement` fact group (`arrangementGroup`, registered from the composition file).
 * - Stable reads other areas bind to: `expectedDay` / `expectedDays` (resolved on demand, possibly
 *   `unknown`, never zero), `arrangement`, `workPattern` (time off's `workPattern(relationship,
 *   interval)`) and `contractualSchedule` (payroll's and obligations' working-time fields). These
 *   do not go through the access kernel: the calling area decides access for its subject.
 * - Screens: `workingTimeCatalogue` (the schedules page), `scheduleChoices` (the Movement step),
 *   `timeTab` (the Person Record's Time tab, read through the access kernel).
 * - Ports (`ports.ts`): the `worktime.*` Rule Parameter catalogue, the `worktime.arrangements` pack
 *   port, and the `worktime.absences` and Planned Shift registries.
 *
 * Hidden: the layering of the Expected Day (roster, pattern, holiday treatment, absences), cycle
 * anchors (a Crew's or the Arrangement's own, Monday for weekly cycles), wall time to instants in the
 * zone of the date, the standard schedule a hire falls back to (made on first use), the pack's
 * checks of an Arrangement and the parameters they resolve.
 */
export { createCrew, createSchedule, createTemplate, ensureStandardSchedule, saveCrew, saveSchedule, saveShiftTemplate, scheduleChoices, workingTimeCatalogue } from './catalogue';
export type {
  CrewChoice, CrewInput, CrewView, ScheduleChoice, ScheduleContentInput, ScheduleDayView, ScheduleInput, ScheduleView, ShiftTemplateInput,
  ShiftTemplateView, WorkingTimeCatalogue,
} from './catalogue';
export { contractualSchedule } from './contractual';
export type { ContractualDay, ContractualSchedule } from './contractual';
export { arrangement, datesOf, expectedDay, expectedDays, loadExpectedDays, workPattern } from './expected';
export type { ExpectedLoad, WorkPatternDay } from './expected';
export { ARRANGEMENT_GROUP, arrangementGroup } from './fact-group';
export type { ArrangementFact, ArrangementInput } from './fact-group';
export { TIME_TAB, timeTab } from './tab';
export type { ArrangementEntry, TimeTabRelationship, TimeTabView, TimeTabWarning } from './tab';
export { crewKind, scheduleKind, shiftTemplateKind, worktimeToday } from './kinds';
export { registerArrangements } from './registration';
export { arrangementsPort, registerAbsenceSource, registerFunctionBonusSource, registerPlannedShiftSource } from './ports';
export type { FunctionBonusSource } from './ports';
export * from './parameters';
export type {
  AbsenceInterval, AbsenceSource, ArrangementCheck, ArrangementFinding, ArrangementRules, BasisView, ContractView, ParameterValues, PlannedShiftSource,
} from './ports';
export type { ControlMode, ExpectedDay, ExpectedSegment, Excused } from './domain/expected';
export type { ScheduleContent, Segment, ShiftTemplateContent, WorkSegment } from './domain/schedules';
export { BASIS_KINDS } from './schema';
export type { Basis } from './schema';
export * as arrangementsInputs from './inputs';
