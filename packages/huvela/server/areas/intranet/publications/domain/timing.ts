/**
 * Schedule, expiry and pin arithmetic of announcements. Pure.
 *
 * - A publication instant is now or later; an expiry, when set, is after the publication instant.
 * - A pin ends no later than 30 days from now and no later than the expiry; only an important
 *   announcement may be pinned; a Space shows at most three active pins.
 * - "Outside working hours" is a warning, not a refusal: before 08:00, from 18:00, or on a Saturday
 *   or Sunday in the Issuer's time zone. The working-time line of the Country Pack (`intranet.conduct`)
 *   does not change this warning: it is shown with the confirmation requests (`announcements`).
 */
import { Duration } from '../../../../kernel/quantities';
import { Instant, LocalDate, LocalTime, type TimeZone } from '../../../../kernel/time';
import type { Priority } from './model';

export const MAX_PIN_DAYS = 30;
export const MAX_PINS_PER_SPACE = 3;
export const WORKING_DAY_START = LocalTime.of(8, 0);
export const WORKING_DAY_END = LocalTime.of(18, 0);

/** Whether a pin is in force at `now`. */
export function pinActive(pinnedUntil: Instant | null, now: Instant): boolean {
  return pinnedUntil !== null && Instant.isAfter(pinnedUntil, now);
}

/** The latest end a pin set at `now` may have. */
export function latestPinEnd(now: Instant, expiresAt: Instant | null): Instant {
  const limit = Instant.plus(now, Duration.hours(MAX_PIN_DAYS * 24));
  return expiresAt !== null && Instant.isBefore(expiresAt, limit) ? expiresAt : limit;
}

export type PinRefusal = 'pin_not_important' | 'pin_not_published' | 'pin_in_past' | 'pin_too_long';

/** Why a pin until `until` is refused, or `null`. Unpinning (`until` null) is always allowed. */
export function checkPin(input: {
  readonly until: Instant | null;
  readonly now: Instant;
  readonly priority: Priority;
  readonly published: boolean;
  readonly expiresAt: Instant | null;
}): PinRefusal | null {
  if (input.until === null) return null;
  if (input.priority !== 'important') return 'pin_not_important';
  if (!input.published) return 'pin_not_published';
  if (!Instant.isAfter(input.until, input.now)) return 'pin_in_past';
  if (Instant.isAfter(input.until, latestPinEnd(input.now, input.expiresAt))) return 'pin_too_long';
  return null;
}

export type TimingRefusal = 'schedule_in_past' | 'expiry_before_publication';

/**
 * Why a publication at `at` (now when absent) with an expiry is refused, or `null`. A schedule a
 * minute in the past is taken as now, so a form sent a little late still publishes.
 */
export function checkTiming(input: { readonly at: Instant | null; readonly expiresAt: Instant | null; readonly now: Instant }): TimingRefusal | null {
  const tolerance = Instant.minus(input.now, Duration.of({ minutes: 1 }));
  if (input.at !== null && Instant.isBefore(input.at, tolerance)) return 'schedule_in_past';
  const start = input.at !== null && Instant.isAfter(input.at, input.now) ? input.at : input.now;
  if (input.expiresAt !== null && !Instant.isAfter(input.expiresAt, start)) return 'expiry_before_publication';
  return null;
}

/** Whether `at` falls outside working hours in `zone`. */
export function outsideWorkingHours(at: Instant, zone: TimeZone): boolean {
  const { date, time } = Instant.inZone(at, zone);
  const day = LocalDate.dayOfWeek(date);
  if (day === 6 || day === 7) return true;
  return LocalTime.compare(time, WORKING_DAY_START) < 0 || LocalTime.compare(time, WORKING_DAY_END) >= 0;
}

/** The calendar day of an instant in `zone`, for collisions on one Audience in one day. */
export function dayOf(at: Instant, zone: TimeZone): LocalDate {
  return Instant.inZone(at, zone).date;
}
