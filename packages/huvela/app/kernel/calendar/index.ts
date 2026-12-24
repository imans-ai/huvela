/**
 * Client entry point of the `calendar` kernel module: holidays, day kinds and deadlines. Never
 * imports `server/` (ADR 0010); the response types in `./types` mirror the routes under
 * `/api/huvela/ui/calendar/` and the server's `deadline` answer.
 *
 * - Reads: `useCalendarYear(selection)`, `useCalendarStructure()`.
 * - Changes: `useRemoveCalendarDay()` asks for confirmation and removes an Organization day.
 * - Components: `CalendarYearPanel` (the Settings page's body for one calendar and year: the year
 *   grid with its layers, the list twin and the day form), `CalendarDayForm` (adds an Organization
 *   day, or removes one of the day it opens on), `DeadlineExplanation` (how a deadline was
 *   reached, for any area that shows one).
 * - Pure: `yearGrid(year, locale, days)` (months, weeks and cells, the week from the locale's first
 *   weekday), `firstWeekday`, `moveDay` (the keyboard's next day), `holidaysOnLayers`, `cellOf`.
 */
export { useCalendarStructure, useCalendarYear, useRemoveCalendarDay } from './queries';
export type { CalendarSelection } from './queries';
export { COVERAGE_LEVELS, ORGANIZATION_DAY_KINDS, coverageNotices, holidayRows, ruleCopy, weekdayOf } from './types';
export type {
  CalendarDayRow, CalendarRef, CalendarYearFound, CalendarYearStale, CalendarYearView, CoverageLevel, CoverageStatus, CoverageWarning,
  DatasetPin, DayFacts, DayKind, DayKindDefinition, DayReason, DeadlineRule, DeadlineStep, DeadlineView, Holiday, HolidayScope, OrganizationDayKind, Shift,
} from './types';
export { CALENDAR_LAYERS, YEAR_DAY_KINDS, cellOf, firstWeekday, holidaysOnLayers, monthOf, moveDay, yearGrid } from './year-grid';
export type { GridDayFacts, GridPosition, YearCell, YearDayKind, YearDays, YearGrid, YearMonth, YearWeek } from './year-grid';
export { default as CalendarDayForm } from './CalendarDayForm.vue';
export { default as CalendarYearPanel } from './CalendarYearPanel.vue';
export { default as DeadlineExplanation } from './DeadlineExplanation.vue';
