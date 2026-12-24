/**
 * The default copy of the primitives, read from `i18n/locales/<locale>/visual.json`. A primitive
 * takes its copy as a prop; a page passes these defaults, or its own wording, when the generic one
 * does not say what the page means.
 */
import { type MaybeRefOrGetter, computed, toValue } from 'vue';
import { useI18n } from '#imports';
import { useTimeFormat } from '../time';
import type { LaneTimelineCopy } from './lanes';
import type { SortableListCopy } from './sortable';
import { STAGE_STATES, type StageTrackCopy } from './stages';
import { addDays } from './timeline-scale';

/** What `GraphCanvas` says to the user. */
export interface GraphCanvasCopy {
  /** The accessible name of the canvas. */
  readonly canvas: string;
  readonly viewCanvas: string;
  readonly viewList: string;
  readonly viewLabel: string;
  readonly zoomIn: string;
  readonly zoomOut: string;
  readonly fit: string;
  readonly fullscreen: string;
  readonly exitFullscreen: string;
  /** Read when the canvas takes focus: the keys it answers to. */
  readonly keys: string;
  readonly empty: string;
  readonly loading: string;
  /** Said beside a node on the path from the focused node to the root. */
  readonly onPath: string;
  more(count: number): string;
  collapse(name: string): string;
  expand(name: string): string;
  selected(name: string): string;
}

/** What `AsOfScrubber` says to the user. */
export interface AsOfScrubberCopy {
  readonly label: string;
  readonly calendar: string;
  readonly slider: string;
  readonly today: string;
  readonly previous: string;
  readonly next: string;
  readonly ticks: string;
  readonly keys: string;
  /** The key that goes to today, shown beside the button. */
  readonly todayKey: string;
  tick(label: string, date: string): string;
}

/** The generic copy of `GraphCanvas`, in the user's language. */
export function useGraphCanvasCopy() {
  const { t } = useI18n();
  return computed<GraphCanvasCopy>(() => ({
    canvas: t('huvela.visual.graph.canvas'),
    viewCanvas: t('huvela.visual.graph.view_canvas'),
    viewList: t('huvela.visual.graph.view_list'),
    viewLabel: t('huvela.visual.graph.view_label'),
    zoomIn: t('huvela.visual.graph.zoom_in'),
    zoomOut: t('huvela.visual.graph.zoom_out'),
    fit: t('huvela.visual.graph.fit'),
    fullscreen: t('huvela.visual.graph.fullscreen'),
    exitFullscreen: t('huvela.visual.graph.exit_fullscreen'),
    keys: t('huvela.visual.graph.keys'),
    empty: t('huvela.visual.graph.empty'),
    loading: t('huvela.visual.graph.loading'),
    onPath: t('huvela.visual.graph.on_path'),
    more: count => t('huvela.visual.graph.more', { count }),
    collapse: name => t('huvela.visual.graph.collapse', { name }),
    expand: name => t('huvela.visual.graph.expand', { name }),
    selected: name => t('huvela.visual.graph.selected', { name }),
  }));
}

/** The generic copy of `AsOfScrubber`, in the user's language. */
export function useAsOfScrubberCopy() {
  const { t } = useI18n();
  return computed<AsOfScrubberCopy>(() => ({
    label: t('huvela.visual.as_of.label'),
    calendar: t('huvela.visual.as_of.calendar'),
    slider: t('huvela.visual.as_of.slider'),
    today: t('huvela.visual.as_of.today'),
    previous: t('huvela.visual.as_of.previous'),
    next: t('huvela.visual.as_of.next'),
    ticks: t('huvela.visual.as_of.ticks'),
    keys: t('huvela.visual.as_of.keys'),
    todayKey: t('huvela.visual.as_of.today_key'),
    tick: (label, date) => t('huvela.visual.as_of.tick', { label, date }),
  }));
}

/** The generic copy of a `StageTrack` named `title` (a getter, so that it follows the language), in the user's language. */
export function useStageTrackCopy(title: MaybeRefOrGetter<string>) {
  const { t } = useI18n();
  const format = useTimeFormat();
  return computed<StageTrackCopy>(() => ({
    title: toValue(title),
    states: Object.fromEntries(STAGE_STATES.map(state => [state, t(`huvela.visual.stage_track.states.${state}`)])) as StageTrackCopy['states'],
    current: t('huvela.visual.stage_track.current'),
    quorum: (needed, of) => t('huvela.visual.stage_track.quorum', { needed, of }),
    due: date => t('huvela.visual.stage_track.due', { date: format.date(date) }),
    overdue: t('huvela.visual.stage_track.overdue'),
    onBehalfOf: name => t('huvela.visual.stage_track.on_behalf_of', { name }),
    findings: count => t('huvela.visual.stage_track.findings', { count }, count),
    instant: at => format.instant(at),
  }));
}

/** The generic copy of a `SortableList` named `title` (a getter, so that it follows the language), in the user's language. */
export function useSortableListCopy(title: MaybeRefOrGetter<string>) {
  const { t } = useI18n();
  return computed<SortableListCopy>(() => ({
    title: toValue(title),
    keys: t('huvela.visual.sortable.keys'),
    earlier: name => t('huvela.visual.sortable.earlier', { name }),
    later: name => t('huvela.visual.sortable.later', { name }),
    moved: (name, position, total) => t('huvela.visual.sortable.moved', { name, position, total }),
    locked: name => t('huvela.visual.sortable.locked', { name }),
  }));
}

/** The generic copy of a `LaneTimeline` named `title` (a getter, so that it follows the language), in the user's language; a period's end is shown as its last day. */
export function useLaneTimelineCopy(title: MaybeRefOrGetter<string>) {
  const { t, locale, localeProperties } = useI18n();
  const format = useTimeFormat();
  return computed<LaneTimelineCopy>(() => ({
    title: toValue(title),
    locale: localeProperties.value.language ?? locale.value,
    date: date => format.date(date),
    period: (from, to) => (to === null
      ? t('huvela.visual.lane_timeline.since', { from: format.date(from) })
      : t('huvela.visual.lane_timeline.between', { from: format.date(from), to: format.date(addDays(to, -1)) })),
    empty: t('huvela.visual.lane_timeline.empty'),
  }));
}
