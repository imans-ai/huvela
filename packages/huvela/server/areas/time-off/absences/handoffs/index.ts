/**
 * The hand-off part of operation group `absences`, re-exported by the group's entry.
 *
 * - Payroll: `payrollFacts`, `factsChangedSince` (and `journalAbsenceEvent`, the reaction that keeps
 *   the journal).
 * - Time tracking: `gapWorklist` and `classifyGap` over the `attendanceGaps` port
 *   (`registerAttendanceGaps`); `recordCompensatory` and `cancelCompensatory` for the hour bank; the
 *   adapters and fakes of `contracts.ts`.
 */
export { cancelCompensatory, recordCompensatory } from './compensatory';
export { datesBetween } from './contracts';
export type { CompensatoryInterval, RecordCompensatoryInput } from './compensatory';
export {
  ATTENDANCE_GAPS_CONTRACT, PAYROLL_FACTS_CONTRACT, excusedFromAway, fakeAttendanceGaps, workPatternFromExpectedDays,
} from './contracts';
export type { ExcusedShape, ExpectedDayShape, WorkDayShape } from './contracts';
export { classifyGap, gapWorklist } from './gaps';
export type { ClassifyGapInput, GapItem, GapWorklist } from './gaps';
export { factsChangedSince, journalAbsenceEvent, payrollFacts } from './payroll';
export type { FactChangeItem, PayrollFacts, PayrollSegmentFact, RelationshipPayrollFacts } from './payroll';
export { attendanceGapsProvider, registerAttendanceGaps } from './ports';
export { registerCompensatoryBank } from './ports';
export type { AttendanceGap, AttendanceGapsProvider } from './ports';
export type { CashOutFact, VacationGrantFact, VacationGrantPeriod } from './seams';
export { FACT_CHANGES, GAP_DECISIONS } from './schema';
export type { FactChange, GapDecision } from './schema';
export * as handoffsInputs from './inputs';
