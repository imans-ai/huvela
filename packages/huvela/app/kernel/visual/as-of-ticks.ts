/**
 * The pure part of `AsOfScrubber`: the tick marks where the data changes and the day arithmetic the
 * control needs, on ISO dates (`YYYY-MM-DD`). No Vue or Nuxt runtime import; tested in
 * `test/client/visual-as-of.test.ts`.
 */

export interface AsOfTick {
  /** An ISO date. */
  readonly date: string;
  /** What changes on it, for the tick's accessible name and tooltip. */
  readonly label: string;
}

const DAY = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export const isIsoDate = (value: string): boolean => ISO.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

const toTime = (date: string): number => Date.parse(`${date}T00:00:00Z`);

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export const daysBetween = (from: string, to: string): number => Math.round((toTime(to) - toTime(from)) / DAY);

export const addDays = (date: string, days: number): string => new Date(toTime(date) + days * DAY).toISOString().slice(0, 10);

/** `date` held between `min` and `max`. */
export function clampDate(date: string, min: string, max: string): string {
  if (date < min) return min;
  if (date > max) return max;
  return date;
}

const sorted = (ticks: readonly AsOfTick[]): AsOfTick[] => [...ticks].sort((a, b) => a.date.localeCompare(b.date));

/** The tick closest to `date` (the earlier one on a tie), or `null` when there are none. */
export function nearestTick(ticks: readonly AsOfTick[], date: string): AsOfTick | null {
  let best: AsOfTick | null = null;
  let distance = Number.POSITIVE_INFINITY;
  for (const tick of sorted(ticks)) {
    const gap = Math.abs(daysBetween(date, tick.date));
    if (gap < distance) {
      best = tick;
      distance = gap;
    }
  }
  return best;
}

/** The last tick strictly before `date`, or `null`. */
export function previousTick(ticks: readonly AsOfTick[], date: string): AsOfTick | null {
  return sorted(ticks).filter(tick => tick.date < date).at(-1) ?? null;
}

/** The first tick strictly after `date`, or `null`. */
export function nextTick(ticks: readonly AsOfTick[], date: string): AsOfTick | null {
  return sorted(ticks).find(tick => tick.date > date) ?? null;
}

/** Where a date sits on the slider, from 0 to 100 (a one-day range sits at 0). */
export function percentOf(date: string, min: string, max: string): number {
  const span = daysBetween(min, max);
  if (span <= 0) return 0;
  return Math.min(100, Math.max(0, (daysBetween(min, date) / span) * 100));
}

/**
 * The limits a slider needs for these ticks: from the first tick (or today, if earlier) to a year
 * after the last tick (or today, if later; 365 days), so a date after the last change can still be read.
 */
export function tickRange(ticks: readonly AsOfTick[], today: string): { min: string; max: string } {
  const dates = ticks.map(tick => tick.date).sort();
  const first = dates[0] ?? today;
  const last = dates.at(-1) ?? today;
  const upper = last > today ? last : today;
  return { min: first < today ? first : today, max: addDays(upper, 365) };
}
