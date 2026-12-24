/**
 * The pure rules of absences and their segments (ADR 0030). No I/O: the group's writer loads the
 * current segments of a relationship, asks these functions and carries out the answer.
 *
 * - `overlaps`: whole-day segments of one relationship never overlap; partial-day segments of one
 *   date may coexist when their intervals do not.
 * - `projectRuns`: what the Absence Timeline must say on each date of an interval, as runs of one
 *   value, from the segments believed now.
 * - `countDays` / `hoursOf`: the quantity of a stretch in its unit.
 */
import { HuvelaError } from '../../../../kernel/errors';
import type { Id } from '../../../../kernel/ids';
import { LocalDate, LocalTime } from '../../../../kernel/time';

export type DayPartCode = 'full' | 'first_half' | 'second_half' | 'interval';

/** A segment believed now, as the projection and the overlap check see it. */
export interface CurrentSegment {
  readonly id: Id;
  readonly absenceId: Id;
  readonly startsOn: LocalDate;
  /** Last day, inclusive; `null` for an open end. */
  readonly endsOn: LocalDate | null;
  readonly dayPart: DayPartCode;
  readonly startTime: LocalTime | null;
  readonly endTime: LocalTime | null;
}

/** A stretch someone wants to record, before it is a segment. */
export interface Stretch {
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate | null;
  readonly dayPart: DayPartCode;
  readonly startTime: LocalTime | null;
  readonly endTime: LocalTime | null;
}

/** A half-open interval of dates, `to` excluded; `null` runs with no end. */
export interface DateInterval {
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

const isWholeDay = (stretch: Stretch) => stretch.dayPart === 'full';

/** The first day after a stretch, or `null` for an open end. */
export const dayAfter = (stretch: { readonly endsOn: LocalDate | null }): LocalDate | null => (stretch.endsOn === null ? null : LocalDate.addDays(stretch.endsOn, 1));

/** Whether two stretches share at least one date. */
export function sharesDates(a: Stretch, b: Stretch): boolean {
  const aEnd = a.endsOn;
  const bEnd = b.endsOn;
  return (bEnd === null || a.startsOn <= bEnd) && (aEnd === null || b.startsOn <= aEnd);
}

/** The minutes of a partial-day stretch's half or interval, for an overlap on one date. */
function minutesOf(stretch: Stretch): { readonly from: number; readonly to: number } {
  if (stretch.dayPart === 'first_half') return { from: 0, to: 720 };
  if (stretch.dayPart === 'second_half') return { from: 720, to: 1440 };
  const toMinutes = (time: LocalTime | null) => {
    if (time === null) return 0;
    const [hours, minutes] = time.split(':');
    return Number(hours) * 60 + Number(minutes);
  };
  return { from: toMinutes(stretch.startTime), to: toMinutes(stretch.endTime) };
}

/**
 * Whether a new stretch collides with a believed one: any shared date where either covers the
 * whole day, or overlapping parts of one date. Halves are compared as the two halves of a day.
 */
export function collides(incoming: Stretch, existing: Stretch): boolean {
  if (!sharesDates(incoming, existing)) return false;
  if (isWholeDay(incoming) || isWholeDay(existing)) return true;
  const a = minutesOf(incoming);
  const b = minutesOf(existing);
  return a.from < b.to && b.from < a.to;
}

/** Refuses a stretch whose shape is wrong: an end before its start, a partial day over several days, an interval that does not run forward. */
export function checkStretch(stretch: Stretch, options: { readonly openEndAllowed: boolean; readonly partialAllowed: boolean }): void {
  const refuse = (rule: string, field: string) => new HuvelaError('invalid_input', {
    i18nKey: `huvela.time_off.absences.errors.${rule}`,
    message: `time-off: ${rule}`,
    details: { rule, issues: [{ path: [field], code: rule, message: `huvela.time_off.absences.errors.${rule}` }] },
  });
  if (stretch.endsOn !== null && stretch.endsOn < stretch.startsOn) throw refuse('end_before_start', 'endsOn');
  if (stretch.endsOn === null && !options.openEndAllowed) throw refuse('end_required', 'endsOn');
  if (stretch.dayPart === 'full') return;
  if (!options.partialAllowed) throw refuse('partial_not_allowed', 'dayPart');
  if (stretch.endsOn === null || stretch.endsOn !== stretch.startsOn) throw refuse('partial_one_day', 'endsOn');
  if (stretch.dayPart === 'interval') {
    if (stretch.startTime === null || stretch.endTime === null) throw refuse('interval_required', 'startTime');
    if (LocalTime.compare(stretch.endTime, stretch.startTime) <= 0) throw refuse('interval_backwards', 'endTime');
  }
}

/** A value of the Absence Timeline as the projection computes it. */
export type ProjectedValue
  = | { readonly state: 'present' }
    | { readonly state: 'away'; readonly absenceId: Id; readonly segmentId: Id }
    | { readonly state: 'partly_away'; readonly absenceId: Id; readonly segmentId: Id };

/** A run of one projected value over `[from, to)`. */
export interface Run extends DateInterval {
  readonly value: ProjectedValue;
}

const sameValue = (a: ProjectedValue, b: ProjectedValue) => {
  if (a.state !== b.state) return false;
  if (a.state === 'present' || b.state === 'present') return true;
  // A partial day is always its own run: each date has its own revision.
  if (a.state === 'partly_away') return false;
  return a.segmentId === b.segmentId;
};

/** The value on one date from the believed segments: a whole-day segment, else the first partial one, else present. */
export function valueOn(segments: readonly CurrentSegment[], date: LocalDate): ProjectedValue {
  const covering = segments.filter(segment => segment.startsOn <= date && (segment.endsOn === null || date <= segment.endsOn));
  const whole = covering.find(segment => segment.dayPart === 'full');
  if (whole) return { state: 'away', absenceId: whole.absenceId, segmentId: whole.id };
  const partial = covering[0];
  if (partial) return { state: 'partly_away', absenceId: partial.absenceId, segmentId: partial.id };
  return { state: 'present' };
}

/**
 * The runs of the Absence Timeline over `[interval.from, interval.to)` from the believed segments.
 * An interval with no end stops after the last date any segment touches, with a final `present`
 * (or the open segment) running on. The walk visits only the dates where the value can change.
 */
export function projectRuns(segments: readonly CurrentSegment[], interval: DateInterval): readonly Run[] {
  const boundaries = new Set<LocalDate>([interval.from]);
  for (const segment of segments) {
    if (segment.startsOn > interval.from && (interval.to === null || segment.startsOn < interval.to)) boundaries.add(segment.startsOn);
    const after = dayAfter(segment);
    if (after !== null && after > interval.from && (interval.to === null || after < interval.to)) boundaries.add(after);
    if (segment.dayPart !== 'full' && segment.startsOn >= interval.from && (interval.to === null || segment.startsOn < interval.to)) {
      boundaries.add(segment.startsOn);
      boundaries.add(LocalDate.addDays(segment.startsOn, 1));
    }
  }
  const starts = [...boundaries].filter(date => interval.to === null || date < interval.to).sort();
  const runs: Run[] = [];
  starts.forEach((from, index) => {
    const next = starts[index + 1] ?? interval.to;
    const value = valueOn(segments, from);
    const last = runs[runs.length - 1];
    if (last && last.to === from && sameValue(last.value, value)) runs[runs.length - 1] = { ...last, to: next };
    else runs.push({ from, to: next, value });
  });
  return runs;
}

/**
 * Counts the days of a whole-day stretch: every day for calendar days, or the days `isWorking`
 * says yes to. A partial day counts as half a day for a half, and is counted in hours for an
 * interval by `hoursOf`.
 */
export function countDays(stretch: Stretch, isWorking: (date: LocalDate) => boolean): { readonly counted: number; readonly skipped: number } {
  const end = stretch.endsOn;
  if (end === null) return { counted: 0, skipped: 0 };
  let counted = 0;
  let skipped = 0;
  for (let date = stretch.startsOn; date <= end; date = LocalDate.addDays(date, 1)) {
    if (isWorking(date)) counted += 1;
    else skipped += 1;
  }
  return { counted, skipped };
}

/** The hours of an interval stretch, as a decimal string with two places at most. */
export function hoursOf(stretch: Stretch): string {
  const { from, to } = minutesOf(stretch);
  const minutes = Math.max(0, to - from);
  if (minutes % 60 === 0) return String(minutes / 60);
  return (minutes / 60).toFixed(2).replace(/0$/, '');
}

/** The dates of a stretch as `[from, to)`; an open end has no `to`. */
export const intervalOf = (stretch: { readonly startsOn: LocalDate; readonly endsOn: LocalDate | null }): DateInterval => ({ from: stretch.startsOn, to: dayAfter(stretch) });

/** The smallest interval covering both; `null` ends win. */
export function union(a: DateInterval, b: DateInterval): DateInterval {
  const from = a.from <= b.from ? a.from : b.from;
  const to = a.to === null || b.to === null ? null : (a.to >= b.to ? a.to : b.to);
  return { from, to };
}
