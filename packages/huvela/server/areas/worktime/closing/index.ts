/**
 * Operation group `closing` of the `worktime` area, server side (ADR 0044), re-exported by the
 * area's entry point.
 *
 * Commands: `saveTimePeriodCalendar`, `openSheets`, `markReviewed`, `waiveGate`, `closeSheets`,
 * `reopenSheet`, `resolveTimeImpact` (the module map's `resolveImpact`), `acknowledgeStatement`,
 * `contestStatement`. Reads: `timePeriodCalendars`, `timePeriods`, `closingProgress`, `timeSheets`
 * and `timeSheet` (lenses `team` and `time`), `myStatements`, `mySheetStatement`, `timeImpacts`.
 * For other groups: `openSheetRange` and the Period Lock owner `worktimePeriods`. Ports (in
 * `ports.ts`): `registerClosingBank`, `registerSheetWatches`, `registerPayPeriodSource`.
 *
 * Hidden: cutting periods, which relationships a period opens sheets for, the gates and `ready`,
 * the order of closing (freeze, bank, statement, lock, hand-off) in one transaction, one lock per
 * sheet version pinning its readings and watching its streams, versions on reopening, which impacts
 * may be carried, Carried Differences, the statement's response window and the silence rule.
 */
export { saveTimePeriodCalendar, timePeriodCalendars, timePeriods } from './calendars';
export type { CalendarInput, CalendarView, PeriodView } from './calendars';
export { openSheetRange, openSheets } from './sheets';
export { closeSheets, markReviewed, reopenSheet, resolveTimeImpact, waiveGate } from './close';
export type { CloseOutcome, ImpactResolutionInput } from './close';
export { STATEMENT_DOCUMENT_TYPE, acknowledgeStatement, contestStatement } from './statement';
export { PIPELINE, closingProgress, mySheetStatement, myStatements, timeImpacts, timeSheet, timeSheets } from './reads';
export type {
  ClosingProgress, EstablishmentProgress, ImpactItem, MySheetStatement, MyStatementItem, PipelineSegment, SheetDetail, SheetLens, SheetList,
  SheetSummary, SheetVersionView,
} from './reads';
export type { DayFacts } from './adapters';
export type { ComputedState, GateOutcome } from './domain/gates';
export type { StatementModel } from './domain/statement';
export { carriedDifferenceCreated, sheetClosed, sheetReopened } from './events';
export { REVIEW_CAPABILITY, carriedDifferenceKind, periodCalendarKind, timePeriodKind, timeSheetKind, worktimePeriods } from './kinds';
export { COMPETENCE_RULES, GATES, SHEET_STATES, WAIVABLE_GATES, WORKER_RESPONSES } from './schema';
export type { CompetenceRule, FrozenSheet, Gate, SheetState, WaivableGate, WorkerResponse } from './schema';
export { registerClosing } from './registration';
export { registerClosingBank, registerPayPeriodSource, registerSheetWatches } from './ports';
export type { BankPosting, ClosingBank, ClosingDay, ClosingSheet, PayPeriodSource, SheetWatchSource, StatementBankSection } from './ports';
export * as closingInputs from './inputs';
