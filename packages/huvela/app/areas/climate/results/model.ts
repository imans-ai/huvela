/**
 * The types the results screens read (they mirror the routes under `/api/huvela/ui/climate/`) and
 * their pure helpers: the fixed favourability bins of the heatmap, how a metric and a group read,
 * and the trend's chart rows. No Nuxt or Vue runtime import.
 */
import type { Stage } from '../../../kernel/visual';
import type { LocalizedText } from '../surveys/model';
import type { Coverage, PublishedCount } from '../rounds/model';

export const SHARING_STAGES = ['owners', 'leadership', 'managers', 'everyone'] as const;
export type SharingStage = (typeof SHARING_STAGES)[number];

export interface Delta {
  readonly points: number;
  readonly small: boolean;
}

export interface Share {
  readonly value: string;
  readonly percent: number;
}

export type MetricView
  = | { readonly state: 'value'; readonly value: number; readonly delta: Delta | null; readonly vsTotal: number | null }
    | { readonly state: 'bands'; readonly bands: readonly Share[] }
    | { readonly state: 'hidden'; readonly minimum: number }
    | { readonly state: 'not_asked' };

export interface GroupLabel {
  readonly dimension: string;
  readonly value: string | null;
  readonly name: string | null;
  readonly kind: 'unit' | 'entity' | 'residual' | 'direct' | 'code';
}

export type Comparison = 'compared' | 'no_comparison' | 'structure_changed' | 'no_previous';

export interface ResultRowView {
  readonly key: string;
  readonly view: string;
  readonly depth: 0 | 1 | 2;
  readonly labels: readonly GroupLabel[];
  readonly state: 'shown' | 'hidden';
  readonly minimum: number;
  readonly answered: PublishedCount | null;
  readonly themes: Readonly<Record<string, MetricView>>;
  readonly enps: MetricView;
  readonly comparison: Comparison;
}

export interface ThemeRef {
  readonly code: string;
  readonly name: LocalizedText | null;
}

export interface DropSignalView {
  readonly id: string;
  readonly view: string;
  readonly cellKey: string;
  readonly labels: readonly GroupLabel[];
  readonly metric: string;
  readonly previous: number;
  readonly current: number;
}

export interface StageEntry {
  readonly stage: SharingStage;
  readonly at: string | null;
}

export interface Sharing {
  readonly stage: SharingStage;
  readonly history: readonly StageEntry[];
  readonly version: number;
  readonly shareOn: string;
  readonly late: boolean;
}

export interface ItemResultView {
  readonly id: string;
  readonly theme: string | null;
  readonly text: LocalizedText;
  readonly type: string;
  readonly decision: 'shown' | 'band_only' | 'hidden';
  readonly bands: readonly Share[];
}

export interface ResultsViewEntry {
  readonly key: string;
  readonly groupBy: readonly string[];
  readonly outcome: 'released' | 'insufficient';
  readonly readable: boolean;
}

export interface RoundResultsView {
  readonly roundId: string;
  readonly surveyId: string;
  readonly title: LocalizedText;
  readonly seriesId: string | null;
  readonly closedAt: string | null;
  readonly outcome: 'released' | 'insufficient';
  readonly insufficient: 'below_minimum' | 'expired' | null;
  readonly minimum: number | null;
  readonly sharing: Sharing;
  readonly views: readonly ResultsViewEntry[];
  readonly view: string;
  readonly viewOutcome: 'released' | 'insufficient';
  readonly themes: readonly ThemeRef[];
  readonly enpsAsked: boolean;
  readonly coverage: Coverage | null;
  readonly answered: PublishedCount | null;
  readonly participation: number | null;
  readonly previous: { readonly roundId: string; readonly closedAt: string | null } | null;
  readonly rows: readonly ResultRowView[];
  readonly items: readonly ItemResultView[];
  readonly signals: readonly DropSignalView[];
  readonly canAdvance: boolean;
  readonly canExport: boolean;
}

export interface TrendPoint {
  readonly roundId: string;
  readonly themes: Readonly<Record<string, number | null>>;
  readonly enps: number | null;
}

export interface TrendLine {
  readonly key: string;
  readonly depth: 0 | 1 | 2;
  readonly labels: readonly GroupLabel[];
  readonly points: readonly TrendPoint[];
}

export interface SeriesTrendView {
  readonly seriesId: string;
  readonly rounds: readonly { readonly roundId: string; readonly closedAt: string | null; readonly outcome: 'released' | 'insufficient' }[];
  readonly themes: readonly ThemeRef[];
  readonly enpsAsked: boolean;
  readonly lines: readonly TrendLine[];
}

export interface TeamRoundView {
  readonly roundId: string;
  readonly title: LocalizedText;
  readonly seriesId: string | null;
  readonly closedAt: string | null;
  readonly stage: SharingStage;
  readonly themes: readonly ThemeRef[];
  readonly enpsAsked: boolean;
  readonly previous: { readonly roundId: string; readonly closedAt: string | null } | null;
  readonly rows: readonly ResultRowView[];
  readonly signals: readonly DropSignalView[];
}

export interface SharedResultView {
  readonly roundId: string;
  readonly title: LocalizedText;
  readonly closedAt: string | null;
  readonly shareOn: string;
  readonly shared: boolean;
  readonly late: boolean;
  readonly insufficient: boolean;
  readonly themes: readonly ThemeRef[];
  readonly enpsAsked: boolean;
  readonly reportingGroup:
    | { readonly state: 'hidden' }
    | { readonly state: 'shown'; readonly labels: readonly GroupLabel[]; readonly themes: Readonly<Record<string, number | null>> }
    | null;
  readonly total: {
    readonly themes: Readonly<Record<string, MetricView>>;
    readonly enps: MetricView;
    readonly answered: PublishedCount | null;
    readonly participation: number | null;
    readonly coverage: Coverage | null;
  } | null;
}

export interface ResultsFile {
  readonly fileName: string;
  readonly contentType: 'text/csv';
  readonly content: string;
  readonly lines: number;
}

/** The fixed favourability bins of the heatmap: under 50, 50–64, 65–74, 75 and over. */
export const FAVOURABILITY_THRESHOLDS = [50, 65, 75] as const;
/** The eNPS bins: under 0, 0–19, 20–39, 40 and over. */
export const ENPS_THRESHOLDS = [0, 20, 40] as const;

/** The column key of eNPS beside the Themes. */
export const ENPS_COLUMN = 'enps';

/** The number a cell prints for a metric, in the mode the page shows: the value, or its difference from the total. */
export function cellNumber(metric: MetricView, mode: 'value' | 'difference'): number | null {
  if (metric.state !== 'value') return null;
  return mode === 'value' ? metric.value : metric.vsTotal;
}

/** A signed whole number of points: `+3`, `−4`, `0`. */
export function signed(points: number): string {
  if (points > 0) return `+${points}`;
  if (points < 0) return `\u2212${Math.abs(points)}`;
  return '0';
}

/** What a group reads as: a key for the copy and its parameter. */
export type LabelCopy
  = | { readonly key: 'name'; readonly name: string }
    | { readonly key: 'residual' | 'direct' | 'unnamed_unit'; readonly name: string | null }
    | { readonly key: 'unknown' }
    | { readonly key: 'code'; readonly dimension: string; readonly value: string };

export function labelCopy(label: GroupLabel): LabelCopy {
  if (label.value === null) return { key: 'unknown' };
  if (label.kind === 'residual' || label.kind === 'direct') return { key: label.kind, name: label.name };
  if (label.kind === 'unit' || label.kind === 'entity') return label.name ? { key: 'name', name: label.name } : { key: 'unnamed_unit', name: null };
  return { key: 'code', dimension: label.dimension, value: label.value };
}

/** The labels a row shows: a Reporting Group under its unit reads as the group alone. */
export function rowLabels(labels: readonly GroupLabel[]): readonly GroupLabel[] {
  const group = labels.find(label => label.dimension === 'reporting_group');
  return group ? [group] : labels;
}

/**
 * The trend's chart rows: one per Round, a value per line for one metric (`enps` or a Theme's
 * code). A point exists only where the cell was shown; `null` is a gap, never a zero.
 */
export function trendRows(trend: SeriesTrendView, metric: string, lines: readonly TrendLine[]): Record<string, string | number | null>[] {
  return trend.rounds.map((round, index) => {
    const row: Record<string, string | number | null> = { round: round.closedAt ?? round.roundId };
    for (const line of lines) {
      const point = line.points[index];
      row[line.key] = point ? (metric === ENPS_COLUMN ? point.enps : point.themes[metric] ?? null) : null;
    }
    return row;
  });
}

/** The next stage a Round can be shared to, or `null` once everyone sees it. */
export function nextStage(stage: SharingStage): SharingStage | null {
  const index = SHARING_STAGES.indexOf(stage);
  return SHARING_STAGES[index + 1] ?? null;
}

/**
 * The sharing stages as a stage track: the stages reached are done (with when), the current one is
 * marked, and `everyone` carries the promised date, overdue once it passed.
 */
export function sharingTrack(sharing: Sharing, copy: { readonly label: (stage: SharingStage) => string; readonly reached: string }): Stage[] {
  const index = SHARING_STAGES.indexOf(sharing.stage);
  return sharing.history.map((entry, position): Stage => ({
    id: entry.stage,
    label: copy.label(entry.stage),
    state: position < index ? 'done' : position === index ? 'current' : 'waiting',
    actors: entry.at ? [{ name: copy.reached, at: entry.at }] : [],
    dueOn: entry.stage === 'everyone' ? sharing.shareOn : null,
    overdue: entry.stage === 'everyone' && sharing.late,
  }));
}
