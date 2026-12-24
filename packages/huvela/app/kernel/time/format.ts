/**
 * Formatting dates, instants and times of day for people, in a locale. Pure functions over the
 * wire forms the screens API sends (ADR 0013): a local date `"2026-11-14"`, an instant
 * `"2026-11-14T13:05:00.000Z"`, a time of day `"22:00:00"`.
 *
 * A local date has no zone, so it is formatted on the UTC scale and never shifts a day in the
 * viewer's zone. An instant is shown in a zone: the one the caller names (the Work Location's,
 * for a time punch) or else the viewer's.
 *
 * Client code never imports server code (ADR 0010): the wire forms are plain strings here.
 */

type DateStyle = 'full' | 'long' | 'medium' | 'short';

const LOCAL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_TIME = /^(\d{2}):(\d{2})(?::(\d{2}))?/;

function utcMilliseconds(date: string): number {
  const match = LOCAL_DATE.exec(date);
  if (!match) throw new RangeError(`Not a local date: ${date}`);
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** `14 de nov. de 2026` in `pt-BR` (`medium`), the same calendar day wherever the viewer is. */
export function formatLocalDate(date: string, locale: string, options: { dateStyle?: DateStyle } = {}): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: options.dateStyle ?? 'medium', timeZone: 'UTC' }).format(utcMilliseconds(date));
}

/** An instant as date and time in `timeZone` (the viewer's when omitted). */
export function formatInstant(
  instant: string,
  locale: string,
  options: { timeZone?: string; dateStyle?: DateStyle; timeStyle?: DateStyle } = {},
): string {
  const milliseconds = Date.parse(instant);
  if (Number.isNaN(milliseconds)) throw new RangeError(`Not an instant: ${instant}`);
  return new Intl.DateTimeFormat(locale, {
    dateStyle: options.dateStyle ?? 'medium',
    timeStyle: options.timeStyle ?? 'short',
    ...(options.timeZone ? { timeZone: options.timeZone } : {}),
  }).format(milliseconds);
}

/** A wall-clock time of day, `22:00` in `pt-BR` and `10:00 PM` in `en-US`. */
export function formatLocalTime(time: string, locale: string, options: { timeStyle?: 'medium' | 'short' } = {}): string {
  const match = LOCAL_TIME.exec(time);
  if (!match) throw new RangeError(`Not a time of day: ${time}`);
  const milliseconds = Date.UTC(1970, 0, 1, Number(match[1]), Number(match[2]), Number(match[3] ?? 0));
  return new Intl.DateTimeFormat(locale, { timeStyle: options.timeStyle ?? 'short', timeZone: 'UTC' }).format(milliseconds);
}
