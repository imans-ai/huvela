/**
 * The shapes the `analytics` kernel returns (an evaluation with its cells and Explanation, a Board
 * with its tiles), as the client reads them. They mirror the server's entry point; client code
 * imports no server code, not even types (ADR 0010). Pure: no Vue, no Nuxt.
 */

export const CELL_STATES = ['value', 'suppressed', 'unavailable', 'not_applicable', 'timeout'] as const;
export type CellState = (typeof CELL_STATES)[number];

export const CELL_REASONS = ['below_minimum', 'dominance', 'membership_change', 'complementary', 'before_cutover', 'not_closed', 'currency_mix', 'no_coverage', 'zero_denominator', 'timeout'] as const;
export type CellReason = (typeof CELL_REASONS)[number];

export const GRANULARITIES = ['month', 'quarter', 'year', 'total'] as const;
export type Granularity = (typeof GRANULARITIES)[number];

export type Aggregation
  = | 'count'
    | 'count_distinct'
    | 'sum'
    | 'average'
    | 'median'
    | 'ratio'
    | 'rate_over_exposure'
    | 'average_over_days'
    | 'maximum';

export type Unit
  = | 'count'
    | 'fte'
    | 'percent'
    | 'days'
    | 'hours'
    | 'ratio'
    | 'money';

export interface Projection {
  readonly method: 'recorded_future' | 'run_rate' | 'same_period_last_year';
  readonly metric: string;
  readonly unit: Unit;
  readonly currency: string | null;
  readonly on: string;
  readonly series: readonly {
    readonly code: string;
    readonly labelKey: string;
    readonly cells: readonly (Period & { readonly kind: 'projection'; readonly value: number | null })[];
  }[];
}

export interface Period {
  readonly from: string;
  readonly to: string;
}

/** The Organization, a Legal Entity, an Establishment or a unit with its descendants. */
export type StandardScope
  = | { readonly kind: 'organization' }
    | { readonly kind: 'legal_entity'; readonly id: string }
    | { readonly kind: 'establishment'; readonly id: string }
    | { readonly kind: 'unit'; readonly id: string };

export interface CellComponents {
  readonly numerator: number;
  readonly denominator: number | null;
  readonly days: number | null;
}

export interface MetricCell {
  readonly key: string;
  readonly bucket: string;
  readonly from: string;
  readonly to: string;
  readonly coordinates: Readonly<Record<string, string | null>>;
  readonly state: CellState;
  readonly value: number | null;
  readonly reason: CellReason | null;
  readonly provisional: boolean;
  readonly components: CellComponents | null;
}

export interface MeasureExplanation {
  readonly source: string;
  readonly sourceVersion: number;
  readonly window: 'reference_date' | 'in_period' | 'exposure';
  readonly kind: 'rows' | 'sum' | 'exposure';
  readonly column: string | null;
  readonly where: Readonly<Record<string, readonly string[]>>;
}

export interface Explanation {
  readonly metric: {
    readonly code: string;
    readonly version: number;
    readonly labelKey: string;
    readonly formulaKey: string;
    readonly change: 'compatible' | 'breaking';
    readonly changelogKey: string;
    readonly exclusionsKey: string | null;
  };
  readonly formula: {
    readonly aggregation: Aggregation;
    readonly scale: number;
    readonly unit: Unit;
    readonly zeroDenominator: 'not_applicable' | 'zero';
    readonly numerator: MeasureExplanation;
    readonly denominator: MeasureExplanation | null;
  };
  readonly period: Period;
  readonly granularity: Granularity;
  readonly referenceDate: 'bucket_end' | null;
  readonly knowledge: { readonly kind: 'current' } | { readonly kind: 'as_known_at'; readonly at: string };
  readonly scope: { readonly scope: StandardScope; readonly limitedToAccess: true };
  readonly dimensions: readonly { readonly code: string; readonly from: string; readonly labelKey: string; readonly parts: readonly ('numerator' | 'denominator')[] }[];
  readonly filters: Readonly<Record<string, readonly string[]>>;
  readonly spine: { readonly code: string; readonly version: number };
  readonly sources: readonly {
    readonly code: string;
    readonly version: number;
    readonly grain: 'event' | 'interval' | 'period';
    readonly closedThrough: string | null;
    readonly completeSince: string | null;
    readonly coverageNotes: readonly string[];
    readonly excludesKey: string | null;
  }[];
  readonly exclusions: readonly { readonly code: string; readonly labelKey?: string; readonly count: number }[];
  readonly provisional: boolean;
  readonly freshness: { readonly calculatedAt: string; readonly includesCorrections: true };
  readonly disclosure: { readonly tier: 'open' | 'sensitive'; readonly minimum: number | null };
  readonly kind: 'fact';
  readonly drill: string | null;
}

export interface Evaluation {
  readonly cells: readonly MetricCell[];
  readonly explanation: Explanation;
  readonly compare: { readonly period: Period; readonly cells: readonly MetricCell[]; readonly explanation: Explanation } | null;
}

export interface ReleasedCell {
  readonly key: string;
  readonly coordinates: Readonly<Record<string, string | null>>;
  readonly state: CellState;
  readonly value: number | null;
  readonly reason: string | null;
}

export type TileDisplay
  = | 'number'
    | 'trend'
    | 'bar'
    | 'table';

export type TileResult
  = | { readonly key: string; readonly kind: 'metric'; readonly metric: string; readonly labelKey: string | null; readonly display: TileDisplay; readonly evaluation: Evaluation }
    | {
      readonly key: string;
      readonly kind: 'released';
      readonly released: string;
      readonly labelKey: string;
      readonly display: 'table';
      readonly cells: { readonly ruleKey: string; readonly releasedAt: string | null; readonly cells: readonly ReleasedCell[] };
    }
    | { readonly key: string; readonly kind: 'error'; readonly labelKey: string | null; readonly error: { readonly code: string; readonly i18nKey: string } };

export interface BoardResult {
  readonly code: string;
  readonly labelKey: string;
  readonly audience: string;
  readonly on: string;
  readonly scope: StandardScope;
  readonly tiles: readonly TileResult[];
}

/** A choice offered by the `ScopePicker`: a Legal Entity, an Establishment or a unit, with its name. */
export interface ScopeOption {
  readonly id: string;
  readonly label: string;
}

/** What the `PeriodPicker` edits: a period of whole months and how it is cut. */
export interface PeriodChoice {
  readonly period: Period;
  readonly granularity: Granularity;
}
