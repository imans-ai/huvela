/**
 * The pure part of `LaneTimeline`: its input shapes, how the items of a lane are stacked into rows,
 * the keyboard neighbours of the roving tab index and the list twin's items. No Vue or Nuxt runtime
 * import.
 */

/** The tones a segment takes; colour never carries meaning alone, so a segment also has its label. */
export const LANE_TONES = ['neutral', 'primary', 'info', 'success', 'warning', 'error'] as const;
export type LaneTone = (typeof LANE_TONES)[number];

/** A pattern drawn over a segment, paired with words in its label or details. */
export type LanePattern = 'dashed' | 'striped';

/** A period on a lane: `to` is the first day it no longer holds, `null` when it has no end. */
export interface LaneSegment {
  readonly id: string;
  readonly from: string;
  readonly to: string | null;
  readonly label: string;
  readonly tone: LaneTone;
  readonly pattern?: LanePattern;
  /** More words for the details shown on hover or focus, one line each. */
  readonly details?: readonly string[];
  readonly href?: string;
}

/** A point on a lane, on one date. */
export interface LaneMarker {
  readonly id: string;
  readonly on: string;
  readonly label: string;
  readonly details?: readonly string[];
  readonly href?: string;
}

export interface Lane {
  readonly id: string;
  readonly label: string;
  readonly segments: readonly LaneSegment[];
  readonly markers?: readonly LaneMarker[];
}

/** A shaded stretch across every lane (a period to tell apart), labelled. */
export interface LaneBand {
  readonly id: string;
  readonly from: string;
  readonly to: string | null;
  readonly label: string;
}

/** The copy a lane timeline shows; the page supplies it in its locale. */
export interface LaneTimelineCopy {
  /** The picture's accessible name. */
  readonly title: string;
  /** The locale of the axis labels (`pt-BR`). */
  readonly locale: string;
  /** A calendar date as the reader reads it. */
  readonly date: (date: string) => string;
  /** A segment's period (`to` exclusive, `null` with no end) in words. */
  readonly period: (from: string, to: string | null) => string;
  /** What an empty lane says. */
  readonly empty: string;
}

/** An item of a lane, as the keyboard and the list twin see it. */
export type LaneItem
  = | { readonly kind: 'segment'; readonly laneId: string; readonly item: LaneSegment }
    | { readonly kind: 'marker'; readonly laneId: string; readonly item: LaneMarker };

const dateOf = (entry: LaneItem) => (entry.kind === 'segment' ? entry.item.from : entry.item.on);
const byDate = (a: LaneItem, b: LaneItem) => {
  const left = dateOf(a);
  const right = dateOf(b);
  if (left !== right) return left < right ? -1 : 1;
  // A segment comes before a marker on the same day.
  return a.kind === b.kind ? 0 : a.kind === 'segment' ? -1 : 1;
};

/** The items of one lane in the order the keyboard walks them: by date, segments before markers on a day. */
export function laneItems(lane: Lane): LaneItem[] {
  return [
    ...lane.segments.map((item): LaneItem => ({ kind: 'segment', laneId: lane.id, item })),
    ...(lane.markers ?? []).map((item): LaneItem => ({ kind: 'marker', laneId: lane.id, item })),
  ].sort(byDate);
}

/** The first item the roving tab index starts on: the first item of the first lane that has one. */
export function firstItem(lanes: readonly Lane[]): string | null {
  for (const lane of lanes) {
    const [first] = laneItems(lane);
    if (first) return first.item.id;
  }
  return null;
}

export type LaneKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End';
export const LANE_KEYS: readonly LaneKey[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];

/**
 * The item a key moves the focus to: left and right along the lane, home and end to its ends, up and
 * down to the item nearest in date on the closest lane that has items. `null` when it stays.
 */
export function neighbour(lanes: readonly Lane[], current: string, key: LaneKey): string | null {
  const ordered = lanes.map(laneItems);
  const laneIndex = ordered.findIndex(items => items.some(entry => entry.item.id === current));
  if (laneIndex < 0) return null;
  const items = ordered[laneIndex]!;
  const index = items.findIndex(entry => entry.item.id === current);
  switch (key) {
    case 'ArrowLeft':
      return items[index - 1]?.item.id ?? null;
    case 'ArrowRight':
      return items[index + 1]?.item.id ?? null;
    case 'Home':
      return index > 0 ? items[0]!.item.id : null;
    case 'End':
      return index < items.length - 1 ? items.at(-1)!.item.id : null;
    case 'ArrowUp':
    case 'ArrowDown': {
      const step = key === 'ArrowUp' ? -1 : 1;
      const at = dateOf(items[index]!);
      for (let other = laneIndex + step; other >= 0 && other < ordered.length; other += step) {
        const candidates = ordered[other]!;
        if (candidates.length === 0) continue;
        // The last item starting on or before the date, else the first one.
        const before = candidates.filter(entry => dateOf(entry) <= at).at(-1);
        return (before ?? candidates[0]!).item.id;
      }
      return null;
    }
  }
}

/**
 * The row of each interval in a lane so that none overlaps another in its row: greedy, in the order
 * given (the lane's date order). Intervals are grid lines, `end` exclusive.
 */
export function stackRows(intervals: readonly { readonly start: number; readonly end: number }[]): number[] {
  const rowEnds: number[] = [];
  return intervals.map((interval) => {
    const row = rowEnds.findIndex(end => end <= interval.start);
    if (row >= 0) {
      rowEnds[row] = interval.end;
      return row;
    }
    rowEnds.push(interval.end);
    return rowEnds.length - 1;
  });
}

/** One day of the list twin: every segment that starts and every marker that falls on it, lane by lane. */
export interface TwinDay {
  readonly on: string;
  readonly items: readonly (LaneItem & { readonly laneLabel: string })[];
}

/** The list twin of the lanes: the days something starts or happens, newest first by default. */
export function twinDays(lanes: readonly Lane[], order: 'asc' | 'desc' = 'desc'): TwinDay[] {
  const days = new Map<string, (LaneItem & { laneLabel: string })[]>();
  for (const lane of lanes) {
    for (const entry of laneItems(lane)) {
      const on = dateOf(entry);
      const list = days.get(on) ?? [];
      list.push({ ...entry, laneLabel: lane.label });
      days.set(on, list);
    }
  }
  const sorted = [...days.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (order === 'desc') sorted.reverse();
  return sorted.map(([on, items]) => ({ on, items }));
}
