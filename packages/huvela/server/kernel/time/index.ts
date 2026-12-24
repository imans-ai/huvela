/**
 * Server entry point of the `time` kernel module: the four time types of ADR 0013 and the clock.
 *
 * The module's only public surface (ADR 0010). It is a pure kernel module: domain code anywhere
 * may use it. What it hides: calendar arithmetic (day numbers, no `Date`) and time-zone rules
 * (read from `Intl`).
 *
 * - `LocalDate` (`"2026-11-14"`): effective and birth dates; `addDays`, `addMonths`, `addYears`,
 *   `daysBetween`, `dayOfWeek`, month bounds.
 * - `Instant` (`"2026-11-14T13:05:00.000Z"`): when something happened; `plus`/`minus` a
 *   Duration, `durationBetween`, `inZone`, `fromLocal` (gaps and overlaps), `startOfDay`.
 * - `LocalTime` (`"22:00:00"`) and `TimeZone` (IANA).
 * - `Clock`, `today(clock, zone)`; `systemClock` for entry points, `fixedClock`/`manualClock` for tests.
 *
 * Each type is a branded string in its wire form, with `parse` (throws `invalid_input`) and a
 * zod `schema` for route input.
 */
export { fixedClock, manualClock, today } from './domain/clock';
export type { Clock, ManualClock } from './domain/clock';
export { Instant, LocalDate, LocalTime, TimeZone } from './domain/values';
export type { DayOfWeek, Disambiguation } from './domain/values';
export { systemClock } from './system-clock';
