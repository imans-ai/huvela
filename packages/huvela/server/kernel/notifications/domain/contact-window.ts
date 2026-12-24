/**
 * The Contact Window (ADR 0145), pure: a weekly working window, the intervals it gives on a local
 * date in a time zone, and the decision at an instant over the intervals every relationship of a
 * person contributes (their union).
 *
 * - A weekly window is a list of spans, each a day of the week with a start and an end on that
 *   day. A span never crosses midnight; a night shift is two spans, or an Establishment without a
 *   single window.
 * - The decision: open when the instant is inside an interval; otherwise closed, with the start of
 *   the next interval; with no next interval, closed with none (an Establishment without a single
 *   window, or no working time within the horizon).
 * - Where the deciding interval came from, most specific first: the Work Schedule, the
 *   Establishment's setting, the Country Pack's default.
 */
import { type DayOfWeek, Instant, LocalDate, LocalTime, type TimeZone } from '../../time';

/** One span of a weekly window: a day of the week (1 Monday to 7 Sunday) from one time to a later one. */
export interface WindowSpan {
  readonly day: DayOfWeek;
  readonly from: LocalTime;
  readonly to: LocalTime;
}

/** A weekly working window: its spans, in day and time order. */
export type WeeklyWindow = readonly WindowSpan[];

/** A stretch of time between two instants, the end excluded. */
export interface Interval {
  readonly from: Instant;
  readonly to: Instant;
}

/** Where a working window came from, most specific first. */
export const WINDOW_SOURCES = ['work_schedule', 'establishment', 'pack_default'] as const;
export type WindowSource = (typeof WINDOW_SOURCES)[number];

/**
 * What a Contact Window answer rests on: a window source; `no_single_window` (an Establishment that
 * works in shifts, with no schedule known); `relaxed` (the Organization relaxed the rule where the
 * pack lets it); `none` (the person has no relationship in force, so no working time applies).
 */
export const CONTACT_SOURCES = [...WINDOW_SOURCES, 'no_single_window', 'relaxed', 'none'] as const;
export type ContactSource = (typeof CONTACT_SOURCES)[number];

export interface SourcedInterval extends Interval {
  readonly source: WindowSource;
}

/** The Contact Window of a person at an instant. */
export interface ContactWindow {
  /** Whether an external channel may contact the person now. */
  readonly open: boolean;
  /** When closed, the next moment it opens; `null` while open, or when no opening is known. */
  readonly nextOpensAt: Instant | null;
  readonly source: ContactSource;
}

/** How an Establishment's window is set: the pack's default, its own window, or no single window (it works in shifts). */
export const ESTABLISHMENT_WINDOW_SETTINGS = ['default', 'window', 'no_single_window'] as const;
export type EstablishmentWindowSetting = (typeof ESTABLISHMENT_WINDOW_SETTINGS)[number];

/** Why a weekly window cannot be saved. */
export type WindowRefusal = 'window_empty' | 'window_too_long' | 'window_span';

const LONGEST_WINDOW = 21;

/** Why a weekly window cannot be saved, or `null` when it can: at least one span, at most 21, each ending after it starts. */
export function refuseWeeklyWindow(window: WeeklyWindow): WindowRefusal | null {
  if (window.length === 0) return 'window_empty';
  if (window.length > LONGEST_WINDOW) return 'window_too_long';
  if (window.some(span => LocalTime.compare(span.from, span.to) >= 0)) return 'window_span';
  return null;
}

/** The spans in day and time order. */
export function orderedWindow(window: WeeklyWindow): WeeklyWindow {
  return [...window].sort((a, b) => a.day - b.day || LocalTime.compare(a.from, b.from) || LocalTime.compare(a.to, b.to));
}

/** The intervals a weekly window gives on a local date in a zone (a span in a clock change keeps its wall-clock ends). */
export function intervalsOn(window: WeeklyWindow, date: LocalDate, zone: TimeZone): Interval[] {
  const day = LocalDate.dayOfWeek(date);
  return window
    .filter(span => span.day === day)
    .map(span => ({ from: Instant.fromLocal(date, span.from, zone, 'compatible'), to: Instant.fromLocal(date, span.to, zone, 'compatible') }))
    .filter(interval => Instant.isBefore(interval.from, interval.to));
}

const rank = (source: WindowSource): number => WINDOW_SOURCES.indexOf(source);

function earliest(intervals: readonly SourcedInterval[]): SourcedInterval | null {
  let best: SourcedInterval | null = null;
  for (const interval of intervals) {
    if (!best) {
      best = interval;
      continue;
    }
    const order = Instant.compare(interval.from, best.from);
    if (order < 0 || (order === 0 && rank(interval.source) < rank(best.source))) best = interval;
  }
  return best;
}

/**
 * The decision at `at` over the union of `intervals`. `withheld`: some relationship sits in an
 * Establishment without a single window and no schedule was known for it. `consulted`: the window
 * sources looked at, so a closed answer with no opening still says what it rests on.
 */
export function decideWindow(at: Instant, intervals: readonly SourcedInterval[], options: { readonly withheld: boolean; readonly consulted: readonly WindowSource[] }): ContactWindow {
  const inside = intervals.filter(interval => !Instant.isAfter(interval.from, at) && Instant.isBefore(at, interval.to));
  if (inside.length > 0) {
    const source = [...inside].sort((a, b) => rank(a.source) - rank(b.source))[0]!.source;
    return { open: true, nextOpensAt: null, source };
  }
  const next = earliest(intervals.filter(interval => Instant.isAfter(interval.from, at)));
  if (next) return { open: false, nextOpensAt: next.from, source: next.source };
  if (options.withheld) return { open: false, nextOpensAt: null, source: 'no_single_window' };
  const source = [...options.consulted].sort((a, b) => rank(a) - rank(b))[0] ?? 'none';
  return { open: source === 'none', nextOpensAt: null, source };
}
