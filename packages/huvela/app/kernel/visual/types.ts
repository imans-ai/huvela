/**
 * The shapes the visual primitives take as props, for pages to type their data with. Pure types:
 * no Vue, no Nuxt.
 */
import type { ChartTone } from './chart-tokens';

/** A series of a `ChartFrame`: the key of each row holding its values, and its name. */
export interface ChartFrameCategory {
  readonly key: string;
  readonly label: string;
}

/** What a `ChartFrame`'s "i" popover says. */
export interface ChartFrameInfo {
  readonly measures: string;
  readonly period: string;
  readonly excludes: string;
  /** When the numbers were read, already formatted. */
  readonly updated?: string;
}

/** The table twin's copy: its caption and the heading of the index column. */
export interface ChartFrameTable {
  readonly caption: string;
  readonly index: string;
}

/** A value the server did not show, with why. */
export interface ChartFrameSuppressed {
  /** The row's index value. */
  readonly index: string;
  /** The series; absent for every series of the row. */
  readonly key?: string;
  readonly reason: string;
}

/** The states a `ChartFrame` draws, named as `HuvelaRegion`'s. */
export type ChartFrameState
  = | 'loading'
    | 'empty'
    | 'error'
    | 'ready';

/** A row or a column of a `HeatGrid`. */
export interface HeatGridAxis {
  readonly key: string;
  readonly label: string;
}

/** One cell of a `HeatGrid`. */
export interface HeatGridCell {
  readonly row: string;
  readonly column: string;
  /** A state key of `states` (closed, blocked…), drawn instead of a bin. */
  readonly state?: string;
  /** The bin, when the caller placed it; else derived from `value`. */
  readonly bin?: number;
  readonly value?: number | string | null;
  /** The cell is hidden for this viewer: "—" with this reason. */
  readonly hiddenReason?: string;
  readonly href?: string;
}

/** How a `HeatGrid` shows a state: its label and an optional icon. */
export interface HeatGridState {
  readonly label: string;
  readonly icon?: string;
}

/** The pattern a segment carries besides its colour. */
export type SegmentPattern
  = | 'stripes'
    | 'dots'
    | 'cross';

/** One segment of a `SegmentedBar`. */
export interface Segment {
  readonly key: string;
  readonly label: string;
  readonly count: number;
  readonly tone: ChartTone;
  readonly pattern?: SegmentPattern;
}
