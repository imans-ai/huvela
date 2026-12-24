/**
 * Comparing two released Rounds: the delta rule and the Drop Signal conditions.
 * Pure: it reads only figures a Release published, never an unrounded or hidden value.
 *
 * - A **delta** is a whole number of points between two released values of the same cell, shown
 *   only when both cells are shown with 10 or more answers (an item the Release `shown`, never
 *   `band_only`). It is a **small change** (greyed) when under 5 points with both cells at 30 or more
 *   answers, or under 10 points otherwise.
 * - A **Theme** is compared over the bank items both Rounds asked (items match by bank key, so by
 *   engine item id), as the unweighted mean of their favourable shares, only where every one of them
 *   is shown in both cells. With the same items it equals the Release's Theme score.
 * - A **Drop Signal** is raised for a cell shown in both Rounds with 10 or more answers and the same
 *   composition: eNPS down 15 points or more, or a Theme down 10 points or more. A cell hidden in
 *   either Round raises nothing.
 */

/** A count as a Release publishes it: exact, or a range `[from, below)`. */
export type Count
  = | { readonly exact: number }
    | { readonly from: number; readonly below: number | null };

/** Under this many points a change between two large cells is small. */
export const SMALL_CHANGE_LARGE = 5;
/** Under this many points a change is small otherwise. */
export const SMALL_CHANGE = 10;
/** Both cells at or above this many answers count as large. */
export const LARGE_CELL = 30;
const MINIMUM_COMPARISON = 10;
/** A Drop Signal: eNPS down this much or more. */
export const ENPS_DROP = 15;
/** A Drop Signal: a Theme down this much or more. */
export const THEME_DROP = 10;

export interface Delta {
  /** Current minus previous, whole points. */
  readonly points: number;
  /** Greyed and labelled "small change". */
  readonly small: boolean;
}

/** Whether a published count is known to be at least `n`. */
export function atLeast(count: Count | null, n: number): boolean {
  if (count === null) return false;
  return 'exact' in count ? count.exact >= n : count.from >= n;
}

export const canCompare = (count: Count | null) => atLeast(count, MINIMUM_COMPARISON);

/** The delta of two released values with their cells' answered counts; `null` when either is missing. */
export function deltaOf(
  current: { readonly value: number | null; readonly answered: Count | null },
  previous: { readonly value: number | null; readonly answered: Count | null },
): Delta | null {
  if (current.value === null || previous.value === null) return null;
  if (!canCompare(current.answered) || !canCompare(previous.answered)) return null;
  const points = current.value - previous.value;
  const large = atLeast(current.answered, LARGE_CELL) && atLeast(previous.answered, LARGE_CELL);
  return { points, small: Math.abs(points) < (large ? SMALL_CHANGE_LARGE : SMALL_CHANGE) };
}

/** What a cell of a Release shows, as the comparison reads it. */
export interface CellFigures {
  /** The cell's comparison key: the same group with the same composition in both Rounds. */
  readonly match: string;
  readonly answered: Count | null;
  /** Favourable share (whole percent) of each scale item the Release shows in the cell. */
  readonly favourable: Readonly<Record<string, number>>;
  /** The eNPS figure, where the eNPS item is shown. */
  readonly enps: number | null;
}

const roundHalfUp = (value: number) => Math.floor(value + 0.5);

/** The Theme over these items: the mean of their favourable shares, only when every one is shown. */
export function themeScore(cell: Pick<CellFigures, 'favourable'>, items: readonly string[]): number | null {
  if (items.length === 0) return null;
  const shares = items.map(item => cell.favourable[item]);
  if (shares.some(share => share === undefined)) return null;
  return roundHalfUp((shares as number[]).reduce((sum, share) => sum + share, 0) / shares.length);
}

/** The items of a Theme both Rounds asked, in the current Round's order. */
export function commonItems(current: readonly string[], previous: readonly string[]): string[] {
  const asked = new Set(previous);
  return current.filter(item => asked.has(item));
}

/** A Theme of one Round: its code and the items it was asked with. */
export interface ThemeItems {
  readonly theme: string;
  readonly items: readonly string[];
}

/** The delta of a Theme between two cells, over the items both Rounds asked. */
export function themeDelta(current: CellFigures, previous: CellFigures, currentItems: readonly string[], previousItems: readonly string[]): Delta | null {
  const items = commonItems(currentItems, previousItems);
  if (items.length === 0) return null;
  return deltaOf({ value: themeScore(current, items), answered: current.answered }, { value: themeScore(previous, items), answered: previous.answered });
}

/** The delta of eNPS between two cells. */
export function enpsDelta(current: CellFigures, previous: CellFigures): Delta | null {
  return deltaOf({ value: current.enps, answered: current.answered }, { value: previous.enps, answered: previous.answered });
}

export interface Drop {
  readonly match: string;
  /** `enps`, or the Theme's code. */
  readonly metric: string;
  readonly previous: number;
  readonly current: number;
}

/** The metric key of eNPS in a Drop. */
export const ENPS_METRIC = 'enps';

/**
 * The Drop Signals of a Release against the previous released Round of its Series: one per cell
 * matched by composition and metric that fell by the threshold, in the order of `current`.
 */
export function dropsOf(input: {
  readonly current: readonly CellFigures[];
  readonly previous: readonly CellFigures[];
  readonly currentThemes: readonly ThemeItems[];
  readonly previousThemes: readonly ThemeItems[];
}): Drop[] {
  const before = new Map(input.previous.map(cell => [cell.match, cell]));
  const drops: Drop[] = [];
  for (const cell of input.current) {
    const old = before.get(cell.match);
    if (!old) continue;
    const enps = enpsDelta(cell, old);
    if (enps !== null && enps.points <= -ENPS_DROP) drops.push({ match: cell.match, metric: ENPS_METRIC, previous: old.enps!, current: cell.enps! });
    for (const theme of input.currentThemes) {
      const earlier = input.previousThemes.find(entry => entry.theme === theme.theme);
      if (!earlier) continue;
      const items = commonItems(theme.items, earlier.items);
      const delta = themeDelta(cell, old, theme.items, earlier.items);
      if (delta !== null && delta.points <= -THEME_DROP) {
        drops.push({ match: cell.match, metric: theme.theme, previous: themeScore(old, items)!, current: themeScore(cell, items)! });
      }
    }
  }
  return drops;
}

/** The sharing stages of a Round, in order: never backwards. */
export const SHARING_STAGES = ['owners', 'leadership', 'managers', 'everyone'] as const;
export type SharingStage = (typeof SHARING_STAGES)[number];

/** Whether `stage` has been reached when the Round stands at `current`. */
export function reached(current: SharingStage, stage: SharingStage): boolean {
  return SHARING_STAGES.indexOf(current) >= SHARING_STAGES.indexOf(stage);
}

/** The stages an advance from `current` to `target` records, in order; empty when it would not move forward. */
export function stagesBetween(current: SharingStage, target: SharingStage): SharingStage[] {
  const from = SHARING_STAGES.indexOf(current);
  const to = SHARING_STAGES.indexOf(target);
  return to <= from ? [] : SHARING_STAGES.slice(from + 1, to + 1);
}
