/**
 * Pure helpers of the punch page: the server's clock as the screen shows it, and local wall time in
 * the punch's legal zone. No Vue or Nuxt import, so they are testable as they are.
 */

/** How far the device's clock is from the server's, in milliseconds (server minus device). */
export function serverOffset(serverNow: string, deviceNowMs: number): number {
  return Date.parse(serverNow) - deviceNowMs;
}

/** The server's "now" given the offset measured at the last response. */
export function serverNowMs(offsetMs: number, deviceNowMs: number): number {
  return deviceNowMs + offsetMs;
}

/** Hours, minutes and seconds of an instant in a zone, in the reader's locale. */
export function wallClock(epochMs: number, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date(epochMs));
}

/** A local date (`2026-11-14`) in the reader's locale, without converting zones. */
export function localDateLabel(date: string, locale: string): string {
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) return date;
  return new Intl.DateTimeFormat(locale, { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(Date.UTC(year, month - 1, day)));
}

/** `HH:MM` of a local time (`08:01:23`). */
export function hoursMinutes(time: string): string {
  return time.slice(0, 5);
}

/** `UTC−03:00` from an offset in seconds. */
export function offsetLabel(offsetSeconds: number): string {
  const sign = offsetSeconds < 0 ? '−' : '+';
  const minutes = Math.abs(Math.round(offsetSeconds / 60));
  return `UTC${sign}${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** A new key for one tap: a retry of the same tap sends it again, a new tap gets a new one. */
export function newTapKey(random: () => string = () => globalThis.crypto.randomUUID()): string {
  return `punch-${random()}`;
}
