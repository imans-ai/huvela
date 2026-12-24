/**
 * Client entry point of the visual primitives (ADR 1000): the generic pieces a page uses when it
 * deserves more than a list and a form (`app/kernel/screens/README.md`), such as a graph canvas, an
 * "as of" scrubber, a lane timeline, a stage track or a chart frame.
 *
 * - A primitive holds no Huvela domain: no domain words, no routes, no access rules. It takes its
 *   data and its copy as props and reports what the user did as events; the page decides what
 *   happens next.
 * - Pages and areas import the App Shell primitives through this entry. Huvela keeps its copy
 *   composables and pure helpers here; the only direct visual-library import is dagre for graph layout.
 * - A client-only kernel module: it has no server folder, composition file or Manifest fragment.
 * - Once two pages use a primitive, it is proposed to the App Shell, and Huvela moves to the App
 *   Shell's component when it ships.
 *
 * Primitives
 * - `GraphCanvas`: a node-and-edge canvas, mostly read, with a layered layout derived on every
 *   render, lazy "+n" branches, focus with a highlighted path, a list twin, the keyboard and an
 *   optional drop of one node on another. Pure helpers: `layoutGraph`, `collapseBranches`,
 *   `pathToRoot`, `zoomLevel`, `indexGraph`, `neighbour`.
 * - `AsOfScrubber`: the effective-dating control, a calendar and a slider with ticks where the data
 *   changes. Pure helpers: `nearestTick`, `previousTick`, `nextTick`.
 * - `StageTrack`: ordered stages with their state, actors, quorum, due date, lock and findings;
 *   horizontal from `@3xl`, vertical below; a selected stage docks the page's `#stage` slot beneath
 *   it. Shapes and helpers in `./stages` (`defaultStage`).
 * - `LaneTimeline`: lanes of segments, markers and bands over a time axis on a CSS grid, with a
 *   roving tab index and a vertical `UTimeline` twin below `@3xl`. The pure scale (`columnOf`,
 *   `spanOf`, `ticksFor`, `dateOfColumn`, `snapRange`, `fitScale`) is in `./timeline-scale`, the
 *   lane helpers (`twinDays`) in `./lanes`.
 * - Default copy: `useGraphCanvasCopy`, `useAsOfScrubberCopy`, `useStageTrackCopy(title)`,
 *   `useLaneTimelineCopy(title)`.
 *
 * Numbers, proportions and differences:
 *
 * - `ChartFrame`: Nuxt UI's `UChart` (line, area, bar, donut) under the Dataviz rules: tokens only,
 *   one y-axis, a tooltip on hover and keyboard focus, the "i" popover, the table twin, the
 *   loading, empty and error states, neutral dashed projections and suppressed values with their
 *   reason. The only way a page draws a chart.
 * - `HeatGrid`: an accessible table of cells carrying a state or a bin of the sequential palette,
 *   with a printed value, a popover, a link, sticky headers and a list on a phone.
 * - `SegmentedBar`: a proportion bar whose segments (and legend, for the keyboard) set a filter.
 * - `RangeBar`: minimum, midpoint and maximum with step ticks and the subject's position.
 * - `DiffPane`: before and after per group; a change is a pattern, an icon and text.
 * - Pure helpers: `chart-tokens.ts` (series to token), `bins.ts` (a value to a bin with fixed
 *   thresholds), `range-geometry.ts`, `diff-rows.ts`, `segments.ts` (bar widths, legend and grid
 *   keys); prop shapes in `types.ts`.
 *
 * Order:
 *
 * - `SortableList`: a list the user reorders by dragging a handle (vue-draggable-plus) or with each
 *   item's "earlier" and "later" buttons; locked items keep their index; each move is announced.
 *   `v-model`, `itemKey`, `itemLabel`, `locked(item)`, `layout` (`row` from `@3xl`, or `column`)
 *   and the `#item` slot, which gets `step(direction)` for a menu. Pure helpers in `./sortable`
 *   (`move`, `stepTarget`); default copy `useSortableListCopy(title)`.
 */
import {
  ImansAsOfScrubber as AsOfScrubber,
  ImansChartFrame as ChartFrame,
  ImansDiffPane as DiffPane,
  ImansGraphCanvas as GraphCanvas,
  ImansHeatGrid as HeatGrid,
  ImansLaneTimeline as LaneTimeline,
  ImansRangeBar as RangeBar,
  ImansSegmentedBar as SegmentedBar,
  ImansSortableList as SortableList,
  ImansStageTrack as StageTrack,
} from '#components';

export { AsOfScrubber, ChartFrame, DiffPane, GraphCanvas, HeatGrid, LaneTimeline, RangeBar, SegmentedBar, SortableList, StageTrack };
export { useAsOfScrubberCopy, useGraphCanvasCopy, useLaneTimelineCopy, useSortableListCopy, useStageTrackCopy } from './copy';
export type { AsOfScrubberCopy, GraphCanvasCopy } from './copy';
export { collapseBranches, descendantsOf, layoutGraph, pathEdges, pathToRoot, zoomLevel } from './graph-layout';
export type { LayoutOptions } from './graph-layout';
export { indexGraph, neighbour } from './graph-keys';
export type { GraphIndex, MoveKey } from './graph-keys';
export type { Box, GraphDirection, GraphEdge, GraphEdgeStyle, GraphNode, GraphZoom } from './graph-types';
export { addDays, clampDate, daysBetween, isIsoDate, nearestTick, nextTick, percentOf, previousTick, tickRange } from './as-of-ticks';
export type { AsOfTick } from './as-of-ticks';
export { STAGE_STATES, defaultStage } from './stages';
export type { Stage, StageActor, StageState, StageTrackCopy } from './stages';
export { LANE_TONES, twinDays } from './lanes';
export type { Lane, LaneBand, LaneItem, LaneMarker, LanePattern, LaneSegment, LaneTimelineCopy, LaneTone } from './lanes';
export { TIME_SCALES, columnOf, dateOfColumn, fitScale, snapRange, spanOf, ticksFor } from './timeline-scale';
export type { DateRange, TimeScale } from './timeline-scale';
export { CATEGORICAL_TOKENS, PROJECTION_TOKEN, SEQUENTIAL_TOKENS, chartVariables, seriesTokens, toneToken } from './chart-tokens';
export type { ChartTone, SeriesToken } from './chart-tokens';
export { MAX_BINS, binOf, binRanges, binToken, defineBins } from './bins';
export type { BinRange, Bins } from './bins';
export { rangeGeometry } from './range-geometry';
export type { RangeGeometry, RangeInput, RangePosition } from './range-geometry';
export { changedTotal, diffGroups, rowChanged } from './diff-rows';
export type { DiffGroup, DiffGroupView, DiffRow, DiffRowView } from './diff-rows';
export type {
  ChartFrameCategory, ChartFrameInfo, ChartFrameState, ChartFrameSuppressed, ChartFrameTable, HeatGridAxis, HeatGridCell, HeatGridState, Segment, SegmentPattern,
} from './types';
export { gridNeighbour, nextKey, segmentLayout } from './segments';
export type { GridPoint, SegmentInput, SegmentLayout } from './segments';
export { move, stepTarget } from './sortable';
export type { LockedTest, SortableListCopy } from './sortable';
