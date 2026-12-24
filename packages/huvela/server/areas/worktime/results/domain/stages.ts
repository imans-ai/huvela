/**
 * The core stages of the calculation (ADR 0042), owned by `worktime` and never replaced by a pack.
 * Pure.
 *
 * 1. **Effective marks**: original punches, minus the disregarded, with pair hints applied, plus the
 *    included marks; in `exception` mode the schedule's marks on a day without a deviation (source
 *    `exception`). Derived marks are frozen in the result and are never punches.
 * 2. **Attribution** of marks to Operational Days by the punch windows of the Expected Days; a mark
 *    outside every window goes to its civil date in the day's zone. A `pair` hint overrides.
 * 3. **Pairing**: alternate entry and exit within the Operational Day, with a declared direction as a
 *    hint; an odd count leaves an orphan and a finding. No pair is ever invented.
 * 4. **Intervals**: worked intervals (pairs, Declared Time), breaks (the gaps, and pre-assigned break
 *    windows carved out of worked time), standby windows.
 * 5. **Comparison** with the Expected Day: each expected boundary against the mark that met it; late,
 *    early leave, extra before and after, unplanned work, the flexible core window.
 */
import type { Id } from '../../../../kernel/ids';
import { Instant, LocalDate } from '../../../../kernel/time';
import type { ExpectedDay } from '../../arrangements/domain/expected';
import type { Comparison, Deviation, TreatmentEffects } from '../ports';
import type { Direction, Mark, Pair, TimeInterval } from './types';

/** A punch as `timeclock`'s read gives it, already attributed to the relationship. */
export interface PunchMark {
  readonly journalId: Id;
  readonly recorderId: Id;
  readonly at: Instant;
  readonly direction: Direction | null;
  readonly annotations: readonly string[];
}

const ms = (instant: Instant) => Instant.toEpochMilliseconds(instant);
export const secondsBetween = (from: Instant, to: Instant): number => Math.max(0, Math.round((ms(to) - ms(from)) / 1000));
const byTime = (a: { at: Instant }, b: { at: Instant }) => ms(a.at) - ms(b.at) || 0;

/** Stage 1: the effective marks of one relationship over a range. Declared Time is kept apart, as intervals. */
export function effectiveMarks(punches: readonly PunchMark[], treatment: TreatmentEffects): Mark[] {
  const hints = new Map(treatment.hints.map(hint => [hint.journalId, hint]));
  const marks: Mark[] = [];
  for (const punch of punches) {
    if (treatment.disregarded.has(punch.journalId)) continue;
    const hint = hints.get(punch.journalId);
    marks.push({
      id: punch.journalId,
      at: punch.at,
      source: 'original',
      journalId: punch.journalId,
      recorderId: punch.recorderId,
      direction: hint?.direction ?? punch.direction,
      dayHint: hint?.dayHint ?? null,
      annotations: punch.annotations,
    });
  }
  for (const included of treatment.included) {
    marks.push({
      id: included.id,
      at: included.at,
      source: 'included',
      journalId: null,
      recorderId: null,
      direction: included.direction,
      dayHint: included.dayHint,
      annotations: [],
    });
  }
  return marks.sort(byTime);
}

/**
 * The schedule's marks for an `exception`-mode day without a deviation: the edges of the expected
 * work segments, derived and labelled (AEJ source X in Brazil).
 */
export function exceptionMarks(expected: ExpectedDay): Mark[] {
  if (expected.controlMode !== 'exception' || expected.state !== 'known' || expected.kind !== 'work') return [];
  return expected.segments
    .filter(segment => segment.kind === 'work')
    .flatMap((segment, index) => [
      { id: `exception:${expected.date}:${index}:in`, at: segment.from, source: 'exception' as const, journalId: null, recorderId: null, direction: 'in' as const, dayHint: expected.date, annotations: [] },
      { id: `exception:${expected.date}:${index}:out`, at: segment.to, source: 'exception' as const, journalId: null, recorderId: null, direction: 'out' as const, dayHint: expected.date, annotations: [] },
    ]);
}

/** The distance from an instant to the nearest boundary of a day's expected segments, in milliseconds. */
function distanceTo(day: ExpectedDay, at: Instant): number {
  const edges = day.segments.flatMap(segment => [ms(segment.from), ms(segment.to)]);
  if (edges.length === 0) return Number.POSITIVE_INFINITY;
  return Math.min(...edges.map(edge => Math.abs(edge - ms(at))));
}

/**
 * Stage 2: the Operational Day of each mark. A `dayHint` wins; else the days whose punch window
 * contains the mark, the one with the nearest expected boundary first; else the civil date in the
 * zone of the day that date names.
 */
export function attribute(marks: readonly Mark[], days: ReadonlyMap<LocalDate, ExpectedDay>): Map<LocalDate, Mark[]> {
  const out = new Map<LocalDate, Mark[]>();
  const ordered = [...days.values()];
  const add = (date: LocalDate, mark: Mark) => out.set(date, [...(out.get(date) ?? []), mark]);
  for (const mark of marks) {
    if (mark.dayHint && days.has(mark.dayHint)) {
      add(mark.dayHint, mark);
      continue;
    }
    const inside = ordered.filter(day => day.punchWindow && ms(day.punchWindow.from) <= ms(mark.at) && ms(mark.at) <= ms(day.punchWindow.to));
    if (inside.length > 0) {
      const best = inside.reduce((a, b) => (distanceTo(b, mark.at) < distanceTo(a, mark.at) ? b : a));
      add(best.date, mark);
      continue;
    }
    const zone = ordered[0]?.zone;
    if (!zone) continue;
    const civil = Instant.inZone(mark.at, zone).date;
    const day = days.get(civil);
    const local = day ? Instant.inZone(mark.at, day.zone).date : civil;
    add(local, mark);
  }
  for (const list of out.values()) list.sort(byTime);
  return out;
}

/** Stage 3: entry and exit alternate; a declared direction is a hint; an odd mark stays an orphan. */
export function pair(marks: readonly Mark[]): { pairs: Pair[]; orphans: Mark[] } {
  const pairs: Pair[] = [];
  const orphans: Mark[] = [];
  let open: Mark | null = null;
  for (const mark of [...marks].sort(byTime)) {
    if (open === null) {
      if (mark.direction === 'out') orphans.push(mark);
      else open = mark;
      continue;
    }
    if (mark.direction === 'in') {
      orphans.push(open);
      open = mark;
      continue;
    }
    pairs.push({ entry: open, exit: mark });
    open = null;
  }
  if (open) orphans.push(open);
  return { pairs, orphans };
}

/** Merges overlapping or touching intervals, ordered. */
export function merge<T extends TimeInterval>(intervals: readonly T[]): T[] {
  const sorted = [...intervals].filter(item => ms(item.to) > ms(item.from)).sort((a, b) => ms(a.from) - ms(b.from));
  const out: T[] = [];
  for (const item of sorted) {
    const last = out.at(-1);
    if (last && ms(item.from) <= ms(last.to)) {
      if (ms(item.to) > ms(last.to)) out[out.length - 1] = { ...last, to: item.to };
    }
    else {
      out.push(item);
    }
  }
  return out;
}

/** The part of `intervals` outside `cut`. */
function subtract<T extends TimeInterval>(intervals: readonly T[], cut: TimeInterval): T[] {
  return intervals.flatMap((item) => {
    if (ms(cut.to) <= ms(item.from) || ms(cut.from) >= ms(item.to)) return [item];
    const parts: T[] = [];
    if (ms(cut.from) > ms(item.from)) parts.push({ ...item, to: cut.from });
    if (ms(cut.to) < ms(item.to)) parts.push({ ...item, from: cut.to });
    return parts;
  });
}

const overlapSeconds = (a: TimeInterval, b: TimeInterval) => {
  const from = Math.max(ms(a.from), ms(b.from));
  const to = Math.min(ms(a.to), ms(b.to));
  return to > from ? Math.round((to - from) / 1000) : 0;
};

export type WorkedSource = 'punched' | 'included' | 'declared' | 'exception';

export interface DayIntervals {
  readonly worked: (TimeInterval & { readonly source: WorkedSource })[];
  readonly breaks: (TimeInterval & { readonly source: 'punched' | 'pre_assigned' })[];
  readonly standby: (TimeInterval & { readonly location: 'remote' | 'on_premises' })[];
  /** Marks derived for the pre-assigned breaks carved out (AEJ source P in Brazil). */
  readonly derived: Mark[];
}

/**
 * Stage 4: worked intervals from the pairs and the day's Declared Time, gaps between them as
 * breaks, pre-assigned fixed breaks carved out of worked time, and the expected standby windows
 * minus the worked time inside them.
 */
export function intervals(expected: ExpectedDay, pairs: readonly Pair[], declared: readonly TimeInterval[]): DayIntervals {
  const sourceOf = (entry: Mark): WorkedSource => (entry.source === 'exception' ? 'exception' : entry.source === 'included' ? 'included' : 'punched');
  let worked = merge<TimeInterval & { source: WorkedSource }>([
    ...pairs.map(item => ({ from: item.entry.at, to: item.exit.at, source: sourceOf(item.entry) })),
    ...declared.map(item => ({ from: item.from, to: item.to, source: 'declared' as const })),
  ]);
  const breaks: (TimeInterval & { source: 'punched' | 'pre_assigned' })[] = [];
  const derived: Mark[] = [];
  for (const segment of expected.segments) {
    if (segment.kind !== 'break' || segment.recording !== 'pre_assigned') continue;
    const covered = worked.some(item => ms(item.from) <= ms(segment.from) && ms(segment.to) <= ms(item.to));
    if (!covered) continue;
    worked = subtract(worked, segment);
    breaks.push({ from: segment.from, to: segment.to, source: 'pre_assigned' });
    derived.push(
      { id: `pre_assigned:${expected.date}:${segment.from}:out`, at: segment.from, source: 'pre_assigned', journalId: null, recorderId: null, direction: 'out', dayHint: expected.date, annotations: [] },
      { id: `pre_assigned:${expected.date}:${segment.from}:in`, at: segment.to, source: 'pre_assigned', journalId: null, recorderId: null, direction: 'in', dayHint: expected.date, annotations: [] },
    );
  }
  for (let index = 1; index < worked.length; index++) {
    const gap = { from: worked[index - 1]!.to, to: worked[index]!.from };
    const preAssigned = breaks.some(item => ms(item.from) === ms(gap.from) && ms(item.to) === ms(gap.to));
    if (!preAssigned && ms(gap.to) > ms(gap.from)) breaks.push({ ...gap, source: 'punched' });
  }
  breaks.sort((a, b) => ms(a.from) - ms(b.from));
  let standby: (TimeInterval & { location: 'remote' | 'on_premises' })[] = expected.segments
    .filter(segment => segment.kind === 'standby')
    .map(segment => ({ from: segment.from, to: segment.to, location: segment.location ?? 'remote' }));
  for (const item of worked) standby = subtract(standby, item);
  return { worked, breaks, standby, derived };
}

/** The expected work blocks: work segments merged across paid breaks, split at punched or pre-assigned unpaid ones. */
function expectedBlocks(expected: ExpectedDay): TimeInterval[] {
  const work = merge(expected.segments.filter(segment => segment.kind === 'work').map(segment => ({ from: segment.from, to: segment.to })));
  let blocks: TimeInterval[] = work;
  for (const segment of expected.segments) {
    if (segment.kind === 'break' && !segment.paid) blocks = subtract(blocks, segment);
  }
  return blocks;
}

/** Stage 5: the worked intervals against the Expected Day. */
export function compare(expected: ExpectedDay, worked: readonly TimeInterval[]): Comparison {
  const workedSeconds = worked.reduce((sum, item) => sum + secondsBetween(item.from, item.to), 0);
  const blocks = expected.kind === 'work' || expected.holidayWorkExpected ? expectedBlocks(expected) : [];
  const base = { workedSeconds, expectedSeconds: expected.remainingSeconds };
  if (blocks.length === 0) {
    const outsideCore = expected.coreWindow ? Math.max(0, secondsBetween(expected.coreWindow.from, expected.coreWindow.to) - worked.reduce((sum, item) => sum + overlapSeconds(item, expected.coreWindow!), 0)) : 0;
    return {
      ...base,
      deviations: [],
      lateSeconds: 0,
      earlyLeaveSeconds: 0,
      extraBeforeSeconds: 0,
      extraAfterSeconds: 0,
      // Work on a rest day or a holiday has its own finding; nothing here is "unplanned".
      unplannedSeconds: 0,
      outsideCoreSeconds: worked.length > 0 ? outsideCore : 0,
    };
  }
  const entries = worked.map(item => item.from);
  const exits = worked.map(item => item.to);
  const used = new Set<string>();
  const nearest = (candidates: readonly Instant[], target: Instant, kind: string): Instant | (null) => {
    let best: Instant | null = null;
    for (const candidate of candidates) {
      const key = `${kind}:${candidate}`;
      if (used.has(key)) continue;
      if (Math.abs(ms(candidate) - ms(target)) > 4 * 3600_000) continue;
      if (best === null || Math.abs(ms(candidate) - ms(target)) < Math.abs(ms(best) - ms(target))) best = candidate;
    }
    if (best) used.add(`${kind}:${best}`);
    return best;
  };
  const deviations: Deviation[] = [];
  for (const block of blocks) {
    const entry = entries.length === blocks.length ? entries[blocks.indexOf(block)]! : nearest(entries, block.from, 'entry');
    const exit = exits.length === blocks.length ? exits[blocks.indexOf(block)]! : nearest(exits, block.to, 'exit');
    deviations.push({ boundary: 'entry', expected: block.from, actual: entry, seconds: entry ? Math.round((ms(entry) - ms(block.from)) / 1000) : 0 });
    deviations.push({ boundary: 'exit', expected: block.to, actual: exit, seconds: exit ? Math.round((ms(exit) - ms(block.to)) / 1000) : 0 });
  }
  const first = deviations[0];
  const last = deviations.at(-1);
  const envelope = { from: blocks[0]!.from, to: blocks.at(-1)!.to };
  const insideEnvelope = worked.reduce((sum, item) => sum + overlapSeconds(item, envelope), 0);
  const before = worked.reduce((sum, item) => sum + overlapSeconds(item, { from: Instant.fromEpochMilliseconds(0), to: envelope.from }), 0);
  const after = worked.reduce((sum, item) => sum + overlapSeconds(item, { from: envelope.to, to: Instant.fromEpochMilliseconds(ms(envelope.to) + 2 * 86_400_000) }), 0);
  const insideBlocks = worked.reduce((sum, item) => sum + blocks.reduce((inner, block) => inner + overlapSeconds(item, block), 0), 0);
  return {
    ...base,
    deviations,
    lateSeconds: first?.actual ? Math.max(0, first.seconds) : 0,
    earlyLeaveSeconds: last?.actual ? Math.max(0, -last.seconds) : 0,
    extraBeforeSeconds: before,
    extraAfterSeconds: after,
    unplannedSeconds: Math.max(0, insideEnvelope - insideBlocks),
    outsideCoreSeconds: 0,
  };
}

/** The local dates from `from` to `to`. */
export function datesBetween(from: LocalDate, to: LocalDate): LocalDate[] {
  const days = LocalDate.daysBetween(from, to);
  return Array.from({ length: Math.max(0, days + 1) }, (_, index) => LocalDate.addDays(from, index));
}

/** The span a picture of the day covers: the civil day in its zone, widened to everything it shows. */
export function dayWindow(expected: ExpectedDay, instants: readonly Instant[]): TimeInterval {
  const start = Instant.startOfDay(expected.date, expected.zone);
  const end = Instant.startOfDay(LocalDate.addDays(expected.date, 1), expected.zone);
  const all = [...instants, ...expected.segments.flatMap(segment => [segment.from, segment.to])].map(ms);
  const from = Math.min(ms(start), ...all);
  const to = Math.max(ms(end), ...all);
  return { from: Instant.fromEpochMilliseconds(from), to: Instant.fromEpochMilliseconds(to) };
}
