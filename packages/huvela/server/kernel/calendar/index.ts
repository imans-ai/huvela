/**
 * Server entry point of the `calendar` kernel module: holidays, day kinds and deadlines.
 *
 * The module's only public surface (ADR 0010). An area gives a calendar, a rule and an anchor date
 * and gets a date with its explanation; it never does business-day arithmetic itself.
 *
 * - Calendars: `calendarOfRelationship(ctx, { relationshipId, date })` (the place of work, from the
 *   employment context; the Legal Entity's, flagged `fallback`, when the work setting is unknown),
 *   `calendarOfEstablishment(ctx, { establishmentId, on? })`, `calendarOfLegalEntity(ctx, { legalEntityId })`.
 * - Readings, each answering `found` with the dataset versions used and the levels of public
 *   holidays that are unknown, or `stale_dataset` past the pack's coverage:
 *   `isBusinessDay(ctx, { calendar, date, dayKind })`, `addBusinessDays(ctx, { calendar, from, days, dayKind })`,
 *   `deadline(ctx, { calendar, rule, anchor })`. Rule kinds: `relative` (calendar or business days,
 *   after or before, calendar days optionally shifted), `day_of_month` with a shift,
 *   `last_business_day`, `earliest_of`, `latest_of`.
 * - Day kinds are purposes (`labour`, `banking`) every pack defines; there is no single notion of
 *   business day, and no reading defaults to the server's date.
 * - Commands: `addCalendarDay` and `removeCalendarDay` (a municipal or other public holiday the pack
 *   does not ship, or a day the employer observes, on a Legal Entity or an Establishment).
 * - Each command reports its date to the Watched Stream `calendar.day` (ADR 0044), whose subject is
 *   the Establishment or Legal Entity the day is on, and publishes `calendar.day.changed.v1` for
 *   recomputing what is still open. A Period Lock built on a calendar lists
 *   `calendarWatches(calendar)` among its `watches` and so hears of the Legal Entity's days too.
 * - The Settings page reads `calendarYear(ctx, { establishmentId? | legalEntityId?, year })`.
 *
 * Hidden: merging the pack's national and subdivision holidays with the Organization's days, the
 * pack-defined day kinds, version selection and stale datasets, and coverage per level (municipal
 * holidays the pack does not ship are shown as unknown, never assumed absent).
 */
export { DAY_KINDS, HOLIDAY_SCOPES } from './ports';
export type { DayKind, HolidayScope } from './ports';
export { ORGANIZATION_DAY_KINDS } from './schema';
export type { OrganizationDayKind } from './schema';
export { COVERAGE_LEVELS, SHIFTS } from './domain/calendar';
export type {
  CombinedRule, CoverageLevel, CoverageStatus, DayFacts, DayOfMonthRule, DayReason, DeadlineRule, DeadlineStep, Holiday, LastBusinessDayRule,
  RelativeRule, Shift, YearCoverage,
} from './domain/calendar';
export { addBusinessDays, calendarOfEstablishment, calendarOfLegalEntity, calendarOfRelationship, deadline, isBusinessDay } from './calendars';
export type {
  AddBusinessDaysFound, AddBusinessDaysResult, BusinessDayFound, BusinessDayResult, Calendar, CalendarStale, CoverageWarning, DeadlineFound,
  DeadlineResult, ReadingBasis,
} from './calendars';
export { addCalendarDay, removeCalendarDay } from './days';
export type { CalendarDayInput, CalendarDayView } from './days';
export { DAY_CHANGES, calendarDayChanged, calendarDayStream, calendarWatches } from './streams';
export type { DayChange } from './streams';
export { calendarYear } from './screen';
export type { CalendarYearFound, CalendarYearStale, CalendarYearView } from './screen';
export { registerCalendar } from './registration';
export * as calendarInputs from './inputs';
