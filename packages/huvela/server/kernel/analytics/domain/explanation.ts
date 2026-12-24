/**
 * The Explanation (ADR 0160): what travels with every evaluation, and the one function that turns a
 * cell's components into its value. The engine computes every value through `recompute`, from
 * components summed at the requested grain (a ratio is recomputed from summed numerators and
 * denominators, never averaged), so whoever holds a value cell and the Explanation can recompute
 * the number and gets the same one.
 */
import type { Instant, LocalDate } from '../../time';
import type { Aggregation, Grain, Tier, Unit, Window } from './definition';
import type { Granularity, Period } from './periods';

/** The state of a cell. */
export const CELL_STATES = ['value', 'suppressed', 'unavailable', 'not_applicable', 'timeout'] as const;
export type CellState = (typeof CELL_STATES)[number];

/** Why a cell has no value (plus `zero_denominator` for rates over nothing). */
export const CELL_REASONS = ['below_minimum', 'dominance', 'membership_change', 'complementary', 'before_cutover', 'not_closed', 'currency_mix', 'no_coverage', 'zero_denominator', 'timeout'] as const;
export type CellReason = (typeof CELL_REASONS)[number];

/** The parts of a value cell: what the formula combines. Never returned for another state. */
export interface CellComponents {
  /** The rows counted, the quantity summed, the distinct count or the median. */
  readonly numerator: number;
  /** The rows of an average, the denominator of a ratio, the days of exposure of a rate. */
  readonly denominator: number | null;
  /** The calendar days of the cell's bucket, which turn days of exposure into an average. */
  readonly days: number | null;
}

/** The formula as the Explanation states it. */
export interface Formula {
  readonly aggregation: Aggregation;
  readonly scale: number;
  readonly unit: Unit;
  readonly zeroDenominator: 'not_applicable' | 'zero';
}

/** Digits a value keeps: enough for a rate, and the same for the engine and whoever recomputes. */
const DIGITS = 6;

const round = (value: number) => {
  const factor = 10 ** DIGITS;
  return Math.round(value * factor) / factor;
};

/** The value of a cell from its components, or `null` when the formula divides by zero. */
export function recompute(formula: Formula, components: CellComponents): number | null {
  const { numerator, denominator, days } = components;
  switch (formula.aggregation) {
    case 'count':
    case 'count_distinct':
    case 'sum':
    case 'median':
      return round(numerator);
    case 'maximum':
      return denominator ? round(numerator) : null;
    case 'average_over_days':
      return days ? round(numerator / days) : null;
    case 'average':
      if (!denominator) return formula.zeroDenominator === 'zero' ? 0 : null;
      return round(numerator / denominator);
    case 'ratio':
      if (!denominator) return formula.zeroDenominator === 'zero' ? 0 : null;
      return round((numerator / denominator) * formula.scale);
    case 'rate_over_exposure': {
      if (!denominator || !days) return formula.zeroDenominator === 'zero' ? 0 : null;
      return round((numerator / (denominator / days)) * formula.scale);
    }
  }
}

/** A measure of the formula as the Explanation names it. */
export interface MeasureExplanation {
  readonly source: string;
  readonly sourceVersion: number;
  readonly window: Window;
  readonly kind: 'rows' | 'sum' | 'exposure';
  readonly column: string | null;
  readonly where: Readonly<Record<string, readonly string[]>>;
}

/** One Fact Source the evaluation read, with what it says about its own data. */
export interface SourceExplanation {
  readonly code: string;
  readonly version: number;
  readonly grain: Grain;
  /** The source is final up to this day; a later cell is provisional. */
  readonly closedThrough: LocalDate | null;
  /** History is complete from this day; an earlier bucket is unavailable (`before_cutover`). */
  readonly completeSince: LocalDate | null;
  /** Copy keys of what the source says about its coverage. */
  readonly coverageNotes: readonly string[];
  /** What the source leaves out, in words. */
  readonly excludesKey: string | null;
}

/** A dimension of the query and where its values come from. */
export interface DimensionExplanation {
  readonly code: string;
  /** `spine`, a Dimension Source's code, or the Fact Source whose column it is. */
  readonly from: string;
  readonly labelKey: string;
  /** Which parts of the formula it splits: a dimension only the numerator has leaves the denominator whole. */
  readonly parts: readonly ('numerator' | 'denominator')[];
}

/** What the evaluation left out, with a count where the viewer may see the rows anyway. */
export interface Exclusion {
  readonly code: string;
  readonly labelKey?: string;
  readonly count: number;
}

/** A Standard Scope (the glossary's): the Organization, a Legal Entity, an Establishment or a unit with its descendants. */
export type StandardScope
  = | { readonly kind: 'organization' }
    | { readonly kind: 'legal_entity'; readonly id: string }
    | { readonly kind: 'establishment'; readonly id: string }
    | { readonly kind: 'unit'; readonly id: string };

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
  readonly formula: Formula & {
    readonly numerator: MeasureExplanation;
    readonly denominator: MeasureExplanation | null;
  };
  readonly period: Period;
  readonly granularity: Granularity;
  /** Stocks are read on each bucket's last day. */
  readonly referenceDate: 'bucket_end' | null;
  readonly knowledge: { readonly kind: 'current' } | { readonly kind: 'as_known_at'; readonly at: Instant };
  /** The scope, always within the viewer's access and never saying by how much. */
  readonly scope: { readonly scope: StandardScope; readonly limitedToAccess: true };
  readonly dimensions: readonly DimensionExplanation[];
  readonly filters: Readonly<Record<string, readonly string[]>>;
  readonly spine: { readonly code: string; readonly version: number };
  readonly sources: readonly SourceExplanation[];
  readonly exclusions: readonly Exclusion[];
  /** Whether some cell touches a period a source has not closed. */
  readonly provisional: boolean;
  readonly freshness: { readonly calculatedAt: Instant; readonly includesCorrections: true };
  readonly disclosure: { readonly tier: Tier; readonly minimum: number | null };
  readonly kind: 'fact';
  readonly drill: string | null;
}
