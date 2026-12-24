/**
 * Operation group `closing` of the `worktime` area, client side: Time Sheets (`SheetTable`),
 * closing progress, periods and calendars, impacts, and the worker's issued statements. Re-exported
 * by the area's client entry. Never imports `server/`.
 */
export { default as SheetTable } from './SheetTable.vue';
export {
  useAcknowledgeStatement, useCalendars, useCloseSheets, useClosingProgress, useContestStatement, useImpacts, useMarkReviewed, useMySheetStatement,
  useMyStatements, usePeriods, useReopenSheet, useResolveImpact, useSaveCalendar, useSheetDetail, useTimeSheets, useWaiveGate,
} from './queries';
export { failedGates, PIPELINE, sheetColor } from './types';
export type {
  CalendarView, CloseOutcome, ComputedState, GateOutcome, ImpactItem, MyStatementItem, MyStatementView, PeriodProgress, PeriodView, SheetDetail, SheetSummary,
  WorkerResponse,
} from './types';
