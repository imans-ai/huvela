import { Duration } from '../../../../kernel/quantities';
import { Instant, type LocalDate, LocalTime, type TimeZone } from '../../../../kernel/time';

export interface Interval { readonly start: Instant; readonly end: Instant }
export const overlaps = (a: Interval, b: Interval): boolean => a.start < b.end && b.start < a.end;
const tickMs = 900_000;

/** Include every UTC bucket touched, even for a non-quarter-hour duration. */
export function claimTicks(start: Instant, until: Instant): Instant[] {
  const end = Instant.toEpochMilliseconds(until);
  const result: Instant[] = [];
  for (let ms = Math.floor(Instant.toEpochMilliseconds(start) / tickMs) * tickMs; ms < end; ms += tickMs) {
    result.push(Instant.fromEpochMilliseconds(ms));
  }
  return result;
}

export function computeSlots(input: {
  date: LocalDate; zone: TimeZone; start: LocalTime; end: LocalTime;
  minutes: number; buffer: number; busy: readonly Interval[];
}): (Interval & { busyUntil: Instant })[] {
  const result: (Interval & { busyUntil: Instant })[] = [];
  const limit = LocalTime.secondOfDay(input.end);
  const closes = Instant.fromLocal(input.date, input.end, input.zone, 'later');
  for (let second = Math.ceil(LocalTime.secondOfDay(input.start) / 900) * 900; second < limit; second += 900) {
    const local = LocalTime.fromSecondOfDay(second);
    const start = Instant.fromLocal(input.date, local, input.zone, 'earlier');
    if (Instant.inZone(start, input.zone).time !== local) continue;
    const end = Instant.plus(start, Duration.minutes(input.minutes));
    const busyUntil = Instant.plus(end, Duration.minutes(input.buffer));
    if (busyUntil > closes || input.busy.some(row => overlaps(row, { start, end: busyUntil }))) continue;
    result.push({ start, end, busyUntil });
  }
  return result;
}
