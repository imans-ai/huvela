/**
 * The Metric contract (ADR 0160), as pure data and the checks the registry makes when
 * an area registers a Fact Source, a Dimension Source or a Metric Definition.
 *
 * - A column's Data Class is never `protected`, `health_clinical`, `whistleblowing_identity`,
 *   `disciplinary` or `talent`, and a dependant is never a subject (`REFUSED_CLASSES`).
 * - The aggregation is one of a closed set; a ratio has a numerator and a denominator, an average
 *   over exposure an exposure denominator; the additivity a Definition declares must be the one its
 *   aggregation and window give (`expectedAdditivity`), so that a stock is never summed over time
 *   and a ratio is never summed or averaged.
 * - An open-tier Metric reads only `employment` and `directory` facts.
 */
import type { DataClass } from '../../access';
import type { LocalDate } from '../../time';
import type { Granularity, Period } from './periods';

/** Never a column of a Fact Source or a Dimension Source. */
export const REFUSED_CLASSES = ['protected', 'health_clinical', 'whistleblowing_identity', 'disciplinary', 'talent'] as const satisfies readonly DataClass[];

/** The classes an open-tier Metric may read: every row is inside the viewer's own reach. */
export const OPEN_TIER_CLASSES = ['employment', 'directory'] as const satisfies readonly DataClass[];

export const GRAINS = ['event', 'interval', 'period'] as const;
export type Grain = (typeof GRAINS)[number];

/** Whom a Fact Source's rows are about; a dependant never is. */
export const SOURCE_SUBJECTS = ['relationship', 'person', 'requisition_slot', 'candidacy', 'none'] as const;
export type SourceSubject = (typeof SOURCE_SUBJECTS)[number];

export const COLUMN_ROLES = ['key', 'date', 'from', 'to', 'dimension', 'quantity'] as const;
export type ColumnRole = (typeof COLUMN_ROLES)[number];

export const COLUMN_TYPES = ['id', 'date', 'code', 'boolean', 'number', 'decimal'] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];

export interface SourceColumn {
  readonly role: ColumnRole;
  readonly type: ColumnType;
  readonly dataClass: DataClass;
  /** The copy key of a dimension's name. */
  readonly labelKey?: string;
  /** Only an Organization-wide row-level Grant can read this breakdown without disclosure. */
  readonly guarded?: 'organization_only';
}

/** How a retained-restricted record's rows count (ADR 0162). */
export const RESTRICTED_BEHAVIOURS = ['counts_in_open_tier', 'excluded'] as const;
export type RestrictedBehaviour = (typeof RESTRICTED_BEHAVIOURS)[number];

/** The closed set of aggregations. */
export const AGGREGATIONS = ['count', 'count_distinct', 'sum', 'average', 'average_over_days', 'median', 'maximum', 'ratio', 'rate_over_exposure'] as const;
export type Aggregation = (typeof AGGREGATIONS)[number];

export const ADDITIVITIES = ['additive', 'semi_additive_time', 'non_additive'] as const;
export type Additivity = (typeof ADDITIVITIES)[number];

/**
 * What a measure reads of its source in a bucket: rows on the bucket's reference date (a stock,
 * interval sources), rows that fall in the bucket (events, and periods that lie inside it), or the
 * days of each interval inside the bucket (exposure).
 */
export const WINDOWS = ['reference_date', 'in_period', 'exposure'] as const;
export type Window = (typeof WINDOWS)[number];

/** How a measure turns its rows into a number: count them, sum a quantity, or sum days of exposure. */
export const MEASURE_KINDS = ['rows', 'sum', 'exposure'] as const;
export type MeasureKind = (typeof MEASURE_KINDS)[number];

export interface Measure {
  /** A registered Fact Source. */
  readonly source: string;
  /** The source versions the Definition was written for; the registered version must be inside. */
  readonly versions?: { readonly from: number; readonly to?: number };
  readonly window: Window;
  readonly kind: MeasureKind;
  /** The quantity column summed (`sum`), or weighting the days (`exposure`, optional). */
  readonly column?: string;
  /** For `count_distinct`: what is counted once. */
  readonly distinct?: 'person' | 'relationship';
  /** Fixed conditions on the source's columns or the spine's dimensions, as codes. */
  readonly where?: Readonly<Record<string, readonly string[]>>;
}

export const UNITS = ['count', 'fte', 'percent', 'days', 'hours', 'ratio', 'money'] as const;
export type Unit = (typeof UNITS)[number];

/** The tiers the engine evaluates. Protected values never enter it. */
export const TIERS = ['open', 'sensitive'] as const;
export type Tier = (typeof TIERS)[number];

/** A query of a fixture: an evaluation of the Metric, without the Metric and the scope. */
export interface FixtureQuery {
  readonly period: Period;
  readonly granularity?: Granularity;
  readonly filters?: Readonly<Record<string, readonly string[]>>;
}

export interface MetricFixture {
  /** The query over the demo data, from the date the demo story is read on. */
  query(on: LocalDate): FixtureQuery;
  /** The value of the Organization's total cell. */
  readonly expected: number;
}

/** One immutable version of a Metric (a Metric Definition). */
export interface MetricDefinition {
  readonly outputGrain?: 'population';
  readonly version: number;
  readonly change: 'compatible' | 'breaking';
  /** The changelog line of this version, in three locales. */
  readonly changelogKey: string;
  readonly aggregation: Aggregation;
  /** The measure of `count`, `count_distinct`, `sum`, `average` and `median`. */
  readonly of?: Measure;
  /** The two measures of `ratio` and `rate_over_exposure`. */
  readonly numerator?: Measure;
  readonly denominator?: Measure;
  /** Multiplies a ratio or a rate (100 for a percentage). */
  readonly scale?: number;
  readonly unit: Unit;
  readonly additivity: Additivity;
  /** The dimensions a query may break the Metric down by, and filter on. */
  readonly dimensions: readonly string[];
  /** Dimensions that are part of the definition even when the caller asks only for a total. */
  readonly requiredDimensions?: readonly string[];
  readonly filters: readonly string[];
  readonly tier: Tier;
  /** The Aggregate Entitlement of a sensitive Metric (`huvela.people_cost.view`). */
  readonly capability?: string | null;
  /** Only an Aggregate Entitlement opens this Metric, even for a holder of the source classes. */
  readonly requireEntitlement?: boolean;
  /** Fewer distinct Persons than this in a cell: the cell is suppressed. */
  readonly minimumPopulation?: number | null;
  /** A ratio over zero: `not_applicable` or zero. */
  readonly zeroDenominator: 'not_applicable' | 'zero';
  /** What the Metric leaves out, in words. */
  readonly exclusionsKey?: string | null;
  /** The route of the owning area's list, under `/huvela/`, or none. */
  readonly drill?: string | null;
  /** The formula in words, in three locales. */
  readonly formulaKey: string;
  readonly fixture: MetricFixture;
}

/** The additivity an aggregation and window give. */
export function expectedAdditivity(definition: Pick<MetricDefinition, 'aggregation' | 'of'>): Additivity {
  if (definition.aggregation === 'count' || definition.aggregation === 'sum') {
    return definition.of?.window === 'reference_date' ? 'semi_additive_time' : 'additive';
  }
  return 'non_additive';
}

/** The measures of a Definition, by their part. */
export function measuresOf(definition: MetricDefinition): { readonly numerator: Measure; readonly denominator: Measure | null } {
  if (definition.aggregation === 'ratio' || definition.aggregation === 'rate_over_exposure') {
    return { numerator: definition.numerator!, denominator: definition.denominator! };
  }
  return { numerator: definition.of!, denominator: null };
}

const fail = (code: string, message: string): never => {
  throw new TypeError(`The Metric ${code} ${message}`);
};

const isPositive = (value: number) => Number.isFinite(value) && value > 0;

/** Refuses a Definition whose parts do not fit together. */
export function checkDefinition(code: string, definition: MetricDefinition): void {
  // ADR 0163.
  if (definition.outputGrain !== undefined && definition.outputGrain !== 'population') fail(code, 'must return population aggregates');
  if (!Number.isInteger(definition.version) || definition.version < 1) fail(code, `has a version that is not a whole number from 1: ${definition.version}`);
  if (!(AGGREGATIONS as readonly string[]).includes(definition.aggregation)) fail(code, `has an aggregation outside the closed set: ${definition.aggregation}`);
  if (!(TIERS as readonly string[]).includes(definition.tier)) fail(code, `has a tier the engine does not evaluate: ${definition.tier}`);
  const twoParts = definition.aggregation === 'ratio' || definition.aggregation === 'rate_over_exposure';
  if (twoParts && (!definition.numerator || !definition.denominator || definition.of)) fail(code, 'is a ratio: it has a numerator and a denominator, and no single measure');
  if (!twoParts && (!definition.of || definition.numerator || definition.denominator)) fail(code, 'has one measure (`of`), and no numerator or denominator');
  const { numerator, denominator } = measuresOf(definition);
  for (const measure of [numerator, denominator]) {
    if (!measure) continue;
    if (!(WINDOWS as readonly string[]).includes(measure.window)) fail(code, `reads a window that does not exist: ${measure.window}`);
    if (!(MEASURE_KINDS as readonly string[]).includes(measure.kind)) fail(code, `has a measure kind that does not exist: ${measure.kind}`);
    if (measure.kind === 'sum' && !measure.column) fail(code, 'sums a measure without naming its column');
    if ((measure.kind === 'exposure') !== (measure.window === 'exposure')) fail(code, 'counts exposure only over the exposure window, and only exposure there');
  }
  switch (definition.aggregation) {
    case 'count':
      if (numerator.kind !== 'rows') fail(code, 'counts rows: its measure is of kind `rows`');
      break;
    case 'count_distinct':
      if (numerator.kind !== 'rows' || !numerator.distinct) fail(code, 'counts distinct Persons or relationships: its measure is of kind `rows` and names `distinct`');
      break;
    case 'sum':
      if (numerator.kind === 'rows') fail(code, 'sums a quantity or exposure, not rows');
      break;
    case 'average':
    case 'median':
    case 'maximum':
      if (numerator.kind !== 'sum' || numerator.window === 'exposure') fail(code, 'summarizes a quantity column over rows');
      break;
    case 'average_over_days':
      if (numerator.kind !== 'exposure') fail(code, 'averages exposure over calendar days');
      break;
    case 'ratio':
      break;
    case 'rate_over_exposure':
      if (denominator?.kind !== 'exposure') fail(code, 'is a rate over exposure: its denominator is an exposure measure');
      if (numerator.window !== 'in_period') fail(code, 'is a rate over exposure: its numerator counts what happened in the period');
      break;
  }
  const additivity = expectedAdditivity(definition);
  if (definition.additivity !== additivity) fail(code, `declares ${definition.additivity}, but its aggregation and window are ${additivity}`);
  if (definition.scale !== undefined && !isPositive(definition.scale)) fail(code, 'has a scale that is not a positive number');
  const minimum = definition.minimumPopulation;
  if (minimum !== undefined && minimum !== null && (!Number.isInteger(minimum) || minimum < 1)) fail(code, 'has a minimum population that is not a whole number from 1');
  if (definition.tier === 'sensitive' && !definition.capability) fail(code, 'is sensitive: it names the Aggregate Entitlement that opens it');
  if (definition.requireEntitlement && definition.tier !== 'sensitive') fail(code, 'requires an Aggregate Entitlement on the open tier');
  for (const filter of definition.filters) if (!definition.dimensions.includes(filter)) fail(code, `filters on ${filter}, which is not one of its dimensions`);
  for (const dimension of definition.requiredDimensions ?? []) if (!definition.dimensions.includes(dimension)) fail(code, `requires an undeclared dimension ${dimension}`);
  if (!Number.isFinite(definition.fixture.expected)) fail(code, 'has a fixture without an expected number');
}

/** Refuses columns of a class the engine never reads. */
export function checkColumns(owner: string, columns: Readonly<Record<string, Pick<SourceColumn, 'dataClass'>>>): void {
  for (const [name, column] of Object.entries(columns)) {
    if ((REFUSED_CLASSES as readonly string[]).includes(column.dataClass)) {
      throw new TypeError(`${owner} declares the column ${name} of class ${column.dataClass}, which never enters analytics`);
    }
  }
}
