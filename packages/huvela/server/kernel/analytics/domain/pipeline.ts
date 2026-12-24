/**
 * The pure core of an evaluation (ADR 0160): rows of the Fact Sources a Metric reads, joined to the
 * Population Spine the viewer may count and to the Dimension Sources of the query, bucketed in
 * time, filtered, grouped, and turned into cells.
 *
 * - Events take their dimensions on the event date; a stock is read on each bucket's last day; a
 *   period row belongs to the bucket that holds it whole (a bucket finer than the source's period
 *   is refused); an interval counted by exposure is split at every change of the spine and of the
 *   query's Dimension Sources, so a day counts once, under the coordinates it had that day.
 * - Each part of the formula (the numerator, the denominator) is grouped on its own, by the
 *   dimensions it has: a dimension that only the numerator's source carries (a separation class)
 *   leaves the denominator whole for every value of it.
 * - A cell's components are summed from the leaves at the requested grain, and its value comes
 *   from `recompute`: totals and margins are never sums or averages of other cells' values.
 * - The scope, the fixed conditions of each measure and the query's filters apply per row; a
 *   retained-restricted record counts only when the tier and every source allow it (ADR 0162).
 */
import { HuvelaError } from '../../errors';
import type { Contribution } from '../../disclosure';
import type { LocalDate } from '../../time';
import type { Grain, Measure, RestrictedBehaviour, SourceColumn } from './definition';
import { type CellComponents, type Exclusion, type Formula, type StandardScope, recompute } from './explanation';
import { type DimensionIndex, type SpineIndex, type SpineInterval, splitAt } from './join';
import { type Bucket, type Period, bucketHolding, bucketOf, contains, daysOf, overlap, referenceDate } from './periods';

/** The most cells one evaluation returns. */
export const CELL_CAP = 2000;

/** The dimensions every spine row carries besides its own coded values. */
export const SPINE_DIMENSIONS = ['legal_entity', 'establishment', 'unit'] as const;

/** A row of a Fact Source: codes, dates and quantities, no names. */
export type FactRow = Readonly<Record<string, string | number | boolean | null>>;

/** A Fact Source as the pipeline reads it. */
export interface PipelineSource {
  readonly code: string;
  readonly grain: Grain;
  readonly subject: 'relationship' | 'person';
  readonly columns: Readonly<Record<string, SourceColumn>>;
  readonly restricted: RestrictedBehaviour;
  readonly coverageColumn?: {
    readonly column: string;
    readonly states: Readonly<Record<string, { readonly labelKey: string; readonly exclude?: true }>>;
  };
  readonly rows: readonly FactRow[];
}

export interface PipelinePart {
  readonly measure: Measure;
  readonly source: PipelineSource;
}

export interface PipelineInput {
  readonly formula: Formula;
  readonly numerator: PipelinePart;
  readonly denominator: PipelinePart | null;
  readonly spine: SpineIndex;
  /** The codes of the spine's own coded values. */
  readonly spineValues: readonly string[];
  readonly dimensionSources: ReadonlyMap<string, DimensionIndex>;
  readonly buckets: readonly Bucket[];
  readonly dimensions: readonly string[];
  readonly filters: Readonly<Record<string, readonly string[]>>;
  readonly scope: StandardScope;
  /** Whether a retained-restricted record may count at all: the Metric is open-tier. */
  readonly openTier: boolean;
}

/** One cell before disclosure: its coordinates, its components and who contributed. */
export interface PipelineCell {
  readonly key: string;
  readonly bucket: Bucket;
  /** The dimensions the cell fixes; the total fixes none. */
  readonly coordinates: Readonly<Record<string, string | null>>;
  readonly components: CellComponents;
  /** The value from the components; `null` when the formula has nothing to divide by. */
  readonly value: number | null;
  /** The distinct Persons behind the cell, for disclosure. Never returned. */
  readonly persons: ReadonlySet<string>;
  readonly numeratorPersons: ReadonlySet<string>;
  readonly denominatorPersons: ReadonlySet<string>;
  readonly contributions: readonly Contribution[];
}

export interface PipelineOutput {
  readonly cells: readonly PipelineCell[];
  readonly exclusions: readonly Exclusion[];
  /** The dimensions of the query each part is split by. */
  readonly partDimensions: { readonly numerator: readonly string[]; readonly denominator: readonly string[] };
}

interface Leaf {
  readonly bucket: Bucket;
  readonly coordinates: Record<string, string | null>;
  rows: number;
  amount: number;
  readonly values: number[];
  readonly persons: Set<string>;
  readonly distinct: Set<string>;
  readonly contributions: Contribution[];
}

/** The refusal of a query that would return more than `CELL_CAP` cells. */
export function tooManyCells(count: number): HuvelaError {
  return new HuvelaError('invalid_input', {
    i18nKey: 'huvela.analytics.errors.too_many_cells',
    params: { count, cap: CELL_CAP },
    message: `analytics: ${count} cells, more than ${CELL_CAP}`,
  });
}

/** The refusal of a granularity finer than a period source's own periods. */
export function finerThanSource(source: string): HuvelaError {
  return new HuvelaError('invalid_input', {
    i18nKey: 'huvela.analytics.errors.finer_than_source',
    params: { source },
    message: `analytics: ${source} has periods longer than the requested buckets`,
  });
}

const text = (value: string | number | boolean | null | undefined): string | null => (value === null || value === undefined ? null : String(value));

const numberOf = (value: string | number | boolean | null | undefined, what: string): number => {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (value === null || value === undefined || value === '' || !Number.isFinite(parsed)) throw new TypeError(`${what} is not a number: ${String(value)}`);
  return parsed;
};

const columnOfRole = (source: PipelineSource, role: SourceColumn['role']): string => {
  const found = Object.entries(source.columns).filter(([, column]) => column.role === role).map(([name]) => name);
  if (found.length !== 1) throw new TypeError(`The Fact Source ${source.code} has ${found.length} columns of role ${role}; it needs one`);
  return found[0]!;
};

export function inScope(scope: StandardScope, row: SpineInterval): boolean {
  switch (scope.kind) {
    case 'organization':
      return true;
    case 'legal_entity':
      return row.legalEntityId === scope.id;
    case 'establishment':
      return row.establishmentId === scope.id;
    case 'unit':
      return row.units.includes(scope.id);
  }
}

const keyOf = (bucket: string, coordinates: Readonly<Record<string, string | null>>, order: readonly string[]) =>
  JSON.stringify([bucket, ...order.filter(code => code in coordinates).map(code => [code, coordinates[code] ?? null])]);

/** Every subset of the query's dimensions, the empty one (the total) first. */
function subsetsOf(dimensions: readonly string[]): string[][] {
  let subsets: string[][] = [[]];
  for (const code of dimensions) subsets = [...subsets, ...subsets.map(subset => [...subset, code])];
  return subsets.sort((a, b) => a.length - b.length);
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Runs the pipeline. Throws `join_cardinality`, `too_many_cells` or `finer_than_source`. */
export function runPipeline(input: PipelineInput): PipelineOutput {
  const spineValues = new Set(input.spineValues);
  const isShared = (code: string) => (SPINE_DIMENSIONS as readonly string[]).includes(code) || spineValues.has(code) || input.dimensionSources.has(code);
  const partHas = (part: PipelinePart, code: string) => isShared(code) || part.source.columns[code]?.role === 'dimension';
  let restrictedLeftOut = 0;
  const coverage = new Map<string, { labelKey: string; relationships: Set<string> }>();

  function dimensionValue(part: PipelinePart, code: string, spine: SpineInterval, row: FactRow, date: LocalDate): string | null {
    if (code === 'legal_entity') return spine.legalEntityId;
    if (code === 'establishment') return spine.establishmentId;
    if (code === 'unit') return spine.units.at(-1) ?? null;
    if (spineValues.has(code)) return spine.values[code] ?? null;
    const dimension = input.dimensionSources.get(code);
    if (dimension) return dimension.on(spine.relationshipId, date);
    if (part.source.columns[code]?.role === 'dimension') return text(row[code]);
    throw new TypeError(`The dimension ${code} is neither the spine's, a Dimension Source nor a column of ${part.source.code}`);
  }

  function conditionValue(part: PipelinePart, code: string, spine: SpineInterval, row: FactRow, date: LocalDate): string | null {
    if (part.source.columns[code]) return text(row[code]);
    return dimensionValue(part, code, spine, row, date);
  }

  function leavesOf(part: PipelinePart): { leaves: Map<string, Leaf>; dimensions: string[] } {
    const { measure, source } = part;
    const dimensions = input.dimensions.filter(code => partHas(part, code));
    const leaves = new Map<string, Leaf>();
    const subjectColumn = source.subject === 'relationship' ? 'relationship' : 'person';
    if (source.columns[subjectColumn]?.role !== 'key') throw new TypeError(`The Fact Source ${source.code} is about a ${source.subject}: its key column is \`${subjectColumn}\``);
    const counts = source.restricted === 'counts_in_open_tier' && input.openTier;

    const spineOf = (row: FactRow, date: LocalDate): SpineInterval | null => {
      const subject = text(row[subjectColumn]);
      if (subject === null) return null;
      return source.subject === 'relationship' ? input.spine.on(subject, date) : input.spine.ofPerson(subject, date);
    };

    const contribute = (bucket: Bucket, spine: SpineInterval | null, row: FactRow, date: LocalDate, amount: number) => {
      if (!spine || !inScope(input.scope, spine)) return;
      if (spine.restricted && !counts) {
        restrictedLeftOut += 1;
        return;
      }
      for (const [code, allowed] of Object.entries(measure.where ?? {})) {
        const value = conditionValue(part, code, spine, row, date);
        if (value === null || !allowed.includes(value)) return;
      }
      const coordinates: Record<string, string | null> = {};
      for (const code of input.dimensions) {
        if (!partHas(part, code)) continue;
        coordinates[code] = dimensionValue(part, code, spine, row, date);
      }
      for (const [code, allowed] of Object.entries(input.filters)) {
        if (!partHas(part, code)) continue;
        const value = code in coordinates ? (coordinates[code] ?? null) : dimensionValue(part, code, spine, row, date);
        if (value === null || !allowed.includes(value)) return;
      }
      if (source.coverageColumn) {
        const state = text(row[source.coverageColumn.column]);
        const rule = state === null ? undefined : source.coverageColumn.states[state];
        if (rule) {
          const key = `${source.code}:${state}`;
          const tally = coverage.get(key) ?? { labelKey: rule.labelKey, relationships: new Set<string>() };
          tally.relationships.add(spine.relationshipId);
          coverage.set(key, tally);
          if (rule.exclude) return;
        }
      }
      const key = keyOf(bucket.key, coordinates, input.dimensions);
      let leaf = leaves.get(key);
      if (!leaf) {
        leaf = { bucket, coordinates, rows: 0, amount: 0, values: [], persons: new Set(), distinct: new Set(), contributions: [] };
        leaves.set(key, leaf);
      }
      leaf.rows += 1;
      leaf.amount += amount;
      leaf.values.push(amount);
      leaf.persons.add(spine.personId);
      if (input.formula.unit === 'money') leaf.contributions.push({ person: spine.personId, amount });
      if (measure.distinct) leaf.distinct.add(measure.distinct === 'person' ? spine.personId : spine.relationshipId);
    };

    const amountOf = (row: FactRow) => (measure.kind === 'sum' ? numberOf(row[measure.column!], `${source.code}.${measure.column}`) : 1);

    for (const row of source.rows) {
      if (source.grain === 'event' && measure.window === 'in_period') {
        const date = text(row[columnOfRole(source, 'date')]) as LocalDate | null;
        if (!date) continue;
        const bucket = bucketOf(input.buckets, date);
        if (bucket) contribute(bucket, spineOf(row, date), row, date, amountOf(row));
        continue;
      }
      if (source.grain === 'period' && measure.window === 'in_period') {
        const period = { from: text(row[columnOfRole(source, 'from')]), to: text(row[columnOfRole(source, 'to')]) } as Period;
        const all = { from: input.buckets[0]!.from, to: input.buckets.at(-1)!.to };
        if (!overlap(period, all)) continue;
        const bucket = bucketHolding(input.buckets, period);
        if (!bucket) throw finerThanSource(source.code);
        const subject = text(row[subjectColumn]);
        const spine = subject === null
          ? null
          : source.subject === 'relationship' ? input.spine.lastWithin(subject, period) : input.spine.ofPerson(subject, period.to);
        const date = spine?.to && spine.to < period.to ? spine.to : period.to;
        contribute(bucket, spine, row, date, amountOf(row));
        continue;
      }
      if (source.grain === 'interval' && source.subject === 'relationship') {
        const from = text(row[columnOfRole(source, 'from')]) as LocalDate | null;
        if (!from) continue;
        const to = (text(row[columnOfRole(source, 'to')]) ?? '9999-12-31') as LocalDate;
        const fact = { from, to };
        const relationshipId = text(row.relationship);
        if (relationshipId === null) continue;
        for (const bucket of input.buckets) {
          if (measure.window === 'reference_date') {
            const date = referenceDate(bucket);
            if (contains(fact, date)) contribute(bucket, input.spine.on(relationshipId, date), row, date, amountOf(row));
            continue;
          }
          if (measure.window !== 'exposure') throw new TypeError(`The Fact Source ${source.code} is an interval source: it is read on a reference date or by exposure`);
          const part = overlap(fact, bucket);
          if (!part) continue;
          for (const segment of input.spine.segments(relationshipId, part)) {
            const changes = [...input.dimensionSources.entries()]
              .filter(([code]) => input.dimensions.includes(code) || code in input.filters || code in (measure.where ?? {}))
              .flatMap(([, index]) => index.changes(relationshipId, segment.period));
            for (const piece of splitAt(segment.period, changes)) {
              const weight = measure.column ? numberOf(row[measure.column], `${source.code}.${measure.column}`) : 1;
              contribute(bucket, segment.row, row, piece.from, daysOf(piece) * weight);
            }
          }
        }
        continue;
      }
      throw new TypeError(`The Fact Source ${source.code} (${source.grain}, about a ${source.subject}) cannot be read over the ${measure.window} window`);
    }
    return { leaves, dimensions };
  }

  const numerator = leavesOf(input.numerator);
  const denominator = input.denominator ? leavesOf(input.denominator) : null;

  /** The cells to return: each bucket's total, and the cells of the parts that carry every dimension of a subset. */
  const wanted = new Map<string, { bucket: Bucket; coordinates: Record<string, string | null> }>();
  for (const bucket of input.buckets) wanted.set(keyOf(bucket.key, {}, input.dimensions), { bucket, coordinates: {} });
  for (const subset of subsetsOf(input.dimensions).filter(item => item.length > 0)) {
    for (const part of [numerator, denominator]) {
      if (!part || !subset.every(code => part.dimensions.includes(code))) continue;
      for (const leaf of part.leaves.values()) {
        const coordinates = Object.fromEntries(subset.map(code => [code, leaf.coordinates[code] ?? null]));
        wanted.set(keyOf(leaf.bucket.key, coordinates, input.dimensions), { bucket: leaf.bucket, coordinates });
      }
    }
    if (wanted.size > CELL_CAP) throw tooManyCells(wanted.size);
  }
  if (wanted.size > CELL_CAP) throw tooManyCells(wanted.size);

  const matching = (part: { leaves: Map<string, Leaf>; dimensions: string[] } | null, bucket: Bucket, coordinates: Readonly<Record<string, string | null>>) => {
    if (!part) return [];
    const fixed = Object.entries(coordinates).filter(([code]) => part.dimensions.includes(code));
    return [...part.leaves.values()].filter(leaf => leaf.bucket.key === bucket.key && fixed.every(([code, value]) => leaf.coordinates[code] === value));
  };

  const cells: PipelineCell[] = [];
  for (const [key, { bucket, coordinates }] of wanted) {
    const top = matching(numerator, bucket, coordinates);
    const bottom = matching(denominator, bucket, coordinates);
    const numeratorPersons = new Set(top.flatMap(leaf => [...leaf.persons]));
    const denominatorPersons = new Set(bottom.flatMap(leaf => [...leaf.persons]));
    const persons = new Set([...numeratorPersons, ...denominatorPersons]);
    const components = componentsOf(input.formula, bucket, top, bottom);
    const empty = (input.formula.aggregation === 'median' || input.formula.aggregation === 'maximum') && components.denominator === 0;
    cells.push({ key, bucket, coordinates, components, value: empty ? null : recompute(input.formula, components), persons, numeratorPersons, denominatorPersons, contributions: top.flatMap(leaf => leaf.contributions) });
  }
  return {
    cells,
    exclusions: [
      ...(restrictedLeftOut > 0 ? [{ code: 'restricted_records', count: restrictedLeftOut }] : []),
      ...[...coverage].map(([code, { labelKey, relationships }]) => ({ code, labelKey, count: relationships.size })),
    ],
    partDimensions: { numerator: numerator.dimensions, denominator: denominator?.dimensions ?? [] },
  };
}

/** A cell's components, summed from the leaves it covers. */
function componentsOf(formula: Formula, bucket: Bucket, top: readonly Leaf[], bottom: readonly Leaf[]): CellComponents {
  const rows = top.reduce((total, leaf) => total + leaf.rows, 0);
  const amount = top.reduce((total, leaf) => total + leaf.amount, 0);
  const below = bottom.reduce((total, leaf) => total + leaf.amount, 0);
  switch (formula.aggregation) {
    case 'count':
      return { numerator: rows, denominator: null, days: null };
    case 'count_distinct': {
      const distinct = new Set<string>();
      for (const leaf of top) for (const item of leaf.distinct) distinct.add(item);
      return { numerator: distinct.size, denominator: null, days: null };
    }
    case 'sum':
      return { numerator: amount, denominator: null, days: null };
    case 'average':
      return { numerator: amount, denominator: rows, days: null };
    case 'average_over_days':
      return { numerator: amount, denominator: null, days: bucket.days };
    case 'maximum': {
      const maximum = top.reduce((largest, leaf) => leaf.values.reduce((prior, value) => Math.max(prior, value), largest), Number.NEGATIVE_INFINITY);
      return { numerator: rows === 0 ? 0 : maximum, denominator: rows, days: null };
    }
    case 'median': {
      const values = top.flatMap(leaf => leaf.values);
      return { numerator: values.length === 0 ? 0 : median(values), denominator: values.length, days: null };
    }
    case 'ratio':
      return { numerator: amount, denominator: below, days: null };
    case 'rate_over_exposure':
      return { numerator: amount, denominator: below, days: bucket.days };
  }
}
