/**
 * Evaluation (ADR 0160): the one pipeline that turns a Metric into cells with an Explanation.
 *
 * 1. The Metric and the version asked (the latest by default) are resolved with their Fact
 *    Sources, the Population Spine and the Dimension Sources of the query; a query outside the
 *    Definition (a dimension or filter it does not declare, more than two dimensions or three
 *    filters, "as known at" over a source that cannot answer it) is refused.
 * 2. The spine is read through the access module, under the engine's capability and the classes of
 *    every column the evaluation reads, so only the viewer's population comes back; on the open
 *    tier that is the viewer's ordinary access. The Fact Sources and Dimension Sources are then read
 *    for those relationships only and joined to it.
 * 3. The pure pipeline buckets, filters and groups, and recomputes every value from summed
 *    components. Every cell then goes through `disclosure`, a bucket before a source's history is
 *    complete is `unavailable` (`before_cutover`), a cell after a source's `closedThrough` is
 *    `provisional`, and a ratio over nothing is `not_applicable`.
 * 4. The result is kept in the cache under the query, the Access Signature and the data version of
 *    every source read. More than 2,000 cells is refused; a read that takes longer than the time
 *    limit gives `timeout` cells and is not kept.
 */
import type { PermissionCode } from '@imans/app-kit';
import type { DataClass } from '../../db/schema/columns';
import { sql } from 'drizzle-orm';
import { type AccessScope, type CoverRequest, accessSignature as signatureOf, covers, readAggregate } from '../access';
import { belowMinimum, minimumOf } from '../disclosure';
import { HuvelaError } from '../errors';
import { type Context, type OperationContext, type Query, defineQuery } from '../http';
import { Id } from '../ids';
import { getEstablishment } from '../structure';
import { Instant, LocalDate } from '../time';
import { cacheKey, cached, remember } from './cache';
import { type Measure, type MetricDefinition, OPEN_TIER_CLASSES, REFUSED_CLASSES, measuresOf } from './domain/definition';
import type { CellComponents, CellReason, CellState, DimensionExplanation, Explanation, Formula, MeasureExplanation, SourceExplanation, StandardScope } from './domain/explanation';
import { type DimensionIndex, indexDimension, indexSpine } from './domain/join';
import { type Comparison, type Granularity, GRANULARITIES, type Period, bucketsOf, checkPeriod, comparedPeriod } from './domain/periods';
import { type PipelineCell, type PipelinePart, SPINE_DIMENSIONS, runPipeline } from './domain/pipeline';
import { discloseBuckets } from './domain/disclose';
import { logEvaluation } from './query-log';
import {
  type DimensionRegistration, type FactSourceRegistration, type RegisteredMetric, type SourceCoverage, type SpineRegistration, dimensionOf, factSourceOf, metricOf, registeredSpine,
} from './registry';
import { versionsOf } from './versions';

/** The capability every evaluation is read under (the engine's own). */
export const ANALYTICS_CAPABILITY = 'huvela.insights.view' as PermissionCode;
const GUARDED_ENTITLEMENT = 'huvela.insights.aggregate_guarded' as PermissionCode;

/** A read of the sources that takes longer than this gives `timeout` cells. */
export const TIME_LIMIT_SECONDS = 10;

export const MAX_DIMENSIONS = 2;
export const MAX_FILTERS = 3;

const readSignature = defineQuery('analytics.accessSignature', (ctx, _input: undefined) => signatureOf(ctx));

export const accessSignature = (ctx: Context): Promise<string> => readSignature(ctx, undefined);

export interface EvaluateQuery {
  readonly metric: string;
  /** A Metric Definition version; the latest when absent. */
  readonly version?: number;
  readonly dimensions?: readonly string[];
  /** Codes allowed per dimension; every filter is a dimension the Definition lets filter on. */
  readonly filters?: Readonly<Record<string, readonly string[]>>;
  readonly period: Period;
  readonly granularity: Granularity;
  readonly scope: StandardScope;
  readonly compare?: Comparison | null;
  /** Evaluate the facts as they were known then; only when every source supports it. */
  readonly asKnownAt?: Instant | null;
}

/** One cell of an evaluation. */
export interface MetricCell {
  readonly key: string;
  readonly bucket: string;
  readonly from: LocalDate;
  readonly to: LocalDate;
  /** The dimensions the cell fixes; the total fixes none. `null` is an unknown value. */
  readonly coordinates: Readonly<Record<string, string | null>>;
  readonly state: CellState;
  readonly value: number | null;
  readonly reason: CellReason | null;
  /** The cell touches a period one of its sources has not closed. */
  readonly provisional: boolean;
  /** What the formula combined: only for a `value` cell, never for a suppressed one. */
  readonly components: CellComponents | null;
}

export interface Evaluation {
  readonly cells: readonly MetricCell[];
  readonly explanation: Explanation;
  /** The same query over the compared period, when one was asked. */
  readonly compare: { readonly period: Period; readonly cells: readonly MetricCell[]; readonly explanation: Explanation } | null;
}

function refuse(rule: string, params: Record<string, string | number> = {}): HuvelaError {
  return new HuvelaError('invalid_input', { i18nKey: `huvela.analytics.errors.${rule}`, params, message: `analytics: ${rule}` });
}

function unsupported(rule: string, params: Record<string, string | number> = {}): HuvelaError {
  return new HuvelaError('unsupported', { i18nKey: `huvela.analytics.errors.${rule}`, params, message: `analytics: ${rule}` });
}

interface Resolved {
  readonly metric: RegisteredMetric;
  readonly definition: MetricDefinition;
  readonly spine: SpineRegistration;
  readonly parts: { readonly numerator: Part; readonly denominator: Part | null };
  readonly dimensionSources: ReadonlyMap<string, DimensionRegistration>;
  readonly dimensions: readonly string[];
  readonly filters: Readonly<Record<string, readonly string[]>>;
  readonly classes: readonly DataClass[];
  readonly guarded: boolean;
  readonly organizationOnly: boolean;
}

interface Part {
  readonly measure: Measure;
  readonly source: FactSourceRegistration;
}

/** Resolve shape without reading any facts. Explorers use this to constrain combinations and filters. */
export function evaluationShape(query: EvaluateQuery) {
  const resolved = resolve(query);
  const parts = [resolved.parts.numerator, ...(resolved.parts.denominator ? [resolved.parts.denominator] : [])];
  const openFilters = resolved.definition.filters.filter(code => parts.every(({ source }) => {
    const column = source.columns[code];
    const spine = resolved.spine.dimensions[code];
    const dimension = dimensionOf(code);
    return !column?.guarded && [column?.dataClass, spine?.dataClass, dimension?.dataClass]
      .every(dataClass => !dataClass || (dataClass !== 'personal_identity' && !(REFUSED_CLASSES as readonly string[]).includes(dataClass)))
      && dimension?.tier !== 'sensitive';
  }));
  return {
    grain: [...new Set(parts.map(({ source, measure }) => `${source.subject}:${source.grain}:${measure.window}`))].sort().join('|'),
    openFilters,
    version: resolved.definition.version,
  };
}

/** The codes a part reads besides the spine: its fixed conditions, the query's dimensions and filters. */
function codesOf(measure: Measure, dimensions: readonly string[], filters: Readonly<Record<string, readonly string[]>>): string[] {
  return [...new Set([...Object.keys(measure.where ?? {}), ...dimensions, ...Object.keys(filters)])];
}

function resolve(query: EvaluateQuery): Resolved {
  const metric = metricOf(query.metric);
  if (!metric) throw new HuvelaError('not_found', { params: { subject: 'metric' }, message: `analytics: no Metric ${query.metric}` });
  const definition = query.version === undefined ? metric.versions.at(-1)! : metric.versions.find(item => item.version === query.version);
  if (!definition) throw new HuvelaError('not_found', { params: { subject: 'metric_version' }, message: `analytics: no version ${query.version} of ${query.metric}` });
  const dimensions = [...new Set([...(definition.requiredDimensions ?? []), ...(query.dimensions ?? [])])];
  const filters = query.filters ?? {};
  if (dimensions.length > MAX_DIMENSIONS) throw refuse('too_many_dimensions', { max: MAX_DIMENSIONS });
  for (const code of dimensions) if (!definition.dimensions.includes(code)) throw refuse('dimension_not_allowed', { dimension: code });
  if (Object.keys(filters).length > MAX_FILTERS) throw refuse('too_many_filters', { max: MAX_FILTERS });
  for (const code of Object.keys(filters)) if (!definition.filters.includes(code)) throw refuse('filter_not_allowed', { dimension: code });
  if (!(GRANULARITIES as readonly string[]).includes(query.granularity)) throw refuse('granularity');
  try {
    checkPeriod(query.period);
  }
  catch {
    throw refuse('period');
  }

  const spine = registeredSpine();
  if (!spine) throw unsupported('no_spine');
  const partOf = (measure: Measure): Part => {
    const source = factSourceOf(measure.source);
    if (!source) throw unsupported('no_source', { source: measure.source });
    const range = measure.versions;
    if (range && (source.version < range.from || (range.to !== undefined && source.version > range.to))) throw unsupported('source_version', { source: source.code });
    if (source.subject !== 'relationship' && source.subject !== 'person') throw unsupported('subject_not_joined', { source: source.code });
    return { measure, source };
  };
  const measures = measuresOf(definition);
  const parts = { numerator: partOf(measures.numerator), denominator: measures.denominator ? partOf(measures.denominator) : null };

  const spineCodes = new Set<string>([...SPINE_DIMENSIONS, ...Object.keys(spine.dimensions)]);
  const dimensionSources = new Map<string, DimensionRegistration>();
  const classes = new Set<DataClass>([spine.dataClass]);
  let guarded = false;
  let organizationOnly = false;
  for (const part of [parts.numerator, parts.denominator]) {
    if (!part) continue;
    for (const [name, column] of Object.entries(part.source.columns)) {
      if (column.role !== 'dimension' || codesOf(part.measure, dimensions, filters).includes(name)) classes.add(column.dataClass);
    }
    for (const code of codesOf(part.measure, dimensions, filters)) {
      const column = part.source.columns[code];
      if (column) {
        if (column.role !== 'dimension') throw refuse('dimension_not_allowed', { dimension: code });
        if (column.guarded === 'organization_only') organizationOnly = true;
        if (column.dataClass === 'personal_identity') guarded = true;
        continue;
      }
      const spineDimension = spine.dimensions[code];
      if (spineDimension) {
        classes.add(spineDimension.dataClass);
        if (spineDimension.dataClass === 'personal_identity') guarded = true;
        continue;
      }
      if (spineCodes.has(code)) continue;
      const dimension = dimensionOf(code);
      if (!dimension) {
        // A dimension only the other part carries leaves this part whole; one nobody carries is missing.
        const other = part === parts.numerator ? parts.denominator : parts.numerator;
        if (other?.source.columns[code]?.role === 'dimension') continue;
        throw unsupported('no_dimension', { dimension: code });
      }
      if (dimension.tier === 'sensitive' || dimension.dataClass === 'personal_identity') guarded = true;
      dimensionSources.set(code, dimension);
      classes.add(dimension.dataClass);
    }
  }
  if (definition.tier === 'open') {
    const outside = [...classes].filter(item => !(OPEN_TIER_CLASSES as readonly string[]).includes(item) && !(guarded && item === 'personal_identity'));
    if (outside.length > 0) throw new TypeError(`The open Metric ${metric.code} reads ${outside.join(', ')}; an open Metric reads only employment and directory facts`);
  }
  guarded ||= organizationOnly;
  if (guarded && (definition.unit === 'money' || ['compensation', 'payroll_financial', 'performance'].some(item => classes.has(item as DataClass)))) {
    throw refuse('guarded_metric');
  }
  // An entitlement cannot be combined with a second entitlement to lift a Guarded Dimension.
  if (guarded && definition.tier === 'sensitive' && definition.capability !== GUARDED_ENTITLEMENT) throw refuse('guarded_metric');
  if (query.asKnownAt) {
    const all = [spine, parts.numerator.source, ...(parts.denominator ? [parts.denominator.source] : []), ...dimensionSources.values()];
    const unable = all.filter(item => !item.supportsAsKnownAt).map(item => item.code);
    if (unable.length > 0) throw refuse('as_known_at_unsupported', { sources: unable.join(', ') });
  }
  return { metric, definition, spine, parts, dimensionSources, dimensions, filters, classes: [...classes].sort(), guarded, organizationOnly };
}

async function accessScope(ctx: OperationContext, scope: StandardScope, on: LocalDate): Promise<AccessScope> {
  switch (scope.kind) {
    case 'organization': return {};
    case 'legal_entity': return { legalEntityIds: [Id.parse(scope.id)] };
    case 'establishment': return { legalEntityIds: [(await getEstablishment(ctx, { id: Id.parse(scope.id), on })).legalEntityId] };
    // Access has no dated unit tree. A unit-only Grant can cover the exact requested unit.
    case 'unit': return { unitIds: [Id.parse(scope.id)] };
  }
}

interface Plan {
  readonly request: CoverRequest;
  readonly sensitive: boolean;
}

async function accessPlan(ctx: OperationContext, resolved: Resolved, query: EvaluateQuery): Promise<Plan> {
  const rowAccess = { capability: ANALYTICS_CAPABILITY, classes: resolved.classes, scope: {} };
  const organizationWide = resolved.organizationOnly && await covers(ctx, rowAccess);
  const sensitive = resolved.definition.tier === 'sensitive' || (resolved.guarded && !organizationWide);
  const scope = sensitive ? await accessScope(ctx, query.scope, query.period.to) : {};
  const request = {
    ...rowAccess,
    scope: organizationWide ? {} : scope,
    entitlement: sensitive ? (resolved.guarded ? GUARDED_ENTITLEMENT : resolved.definition.capability as PermissionCode) : null,
    requireEntitlement: resolved.definition.requireEntitlement || (resolved.organizationOnly && !organizationWide),
  };
  return { request, sensitive };
}

export interface EvaluationPins {
  readonly versions: Readonly<Record<string, number>>;
  readonly sourcePins: readonly (LocalDate | null)[];
}

interface PeriodEvaluation extends Omit<Evaluation, 'compare'> {
  readonly raw: readonly PipelineCell[];
  readonly aggregate: boolean;
  readonly pins: EvaluationPins;
}

const TIMED_OUT = Symbol('timeout');

/** Runs `read` and gives up after the time limit, on the wall clock or on the context's clock. */
async function withinLimit<T>(ctx: OperationContext, started: Instant, read: () => Promise<T>): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<typeof TIMED_OUT>((settle) => {
    timer = setTimeout(() => settle(TIMED_OUT), TIME_LIMIT_SECONDS * 1000);
  });
  try {
    const value = await Promise.race([read(), limit]);
    if (value === TIMED_OUT) return TIMED_OUT;
    return Instant.durationBetween(started, ctx.clock.now()).toSeconds() > TIME_LIMIT_SECONDS ? TIMED_OUT : value;
  }
  finally {
    clearTimeout(timer);
  }
}

const measureExplanation = (part: Part): MeasureExplanation => ({
  source: part.source.code,
  sourceVersion: part.source.version,
  window: part.measure.window,
  kind: part.measure.kind,
  column: part.measure.column ?? null,
  where: part.measure.where ?? {},
});

function latest(dates: readonly (LocalDate | null)[]): LocalDate | null {
  const known = dates.filter((date): date is LocalDate => date !== null);
  return known.length === 0 ? null : known.reduce((a, b) => (a > b ? a : b));
}

function earliest(dates: readonly (LocalDate | null)[]): LocalDate | null {
  if (dates.some(date => date === null)) return null;
  return (dates as LocalDate[]).reduce((a, b) => (a < b ? a : b));
}

/** Evaluates one period of a resolved query, from the cache when its key is there. */
async function evaluatePeriod(ctx: OperationContext, resolved: Resolved, query: EvaluateQuery, period: Period, signature: string, plan: Plan | null): Promise<PeriodEvaluation> {
  const { definition, metric, spine, parts } = resolved;
  const asKnownAt = query.asKnownAt ?? null;
  const sourceCodes = [spine.code, parts.numerator.source.code, ...(parts.denominator ? [parts.denominator.source.code] : []), ...resolved.dimensionSources.keys()];
  const versions = await versionsOf(ctx, sourceCodes);
  const sourcePins = await Promise.all([parts.numerator.source, parts.denominator?.source].map(source => source?.cachePin?.(ctx, query.scope) ?? null));
  const key = cacheKey({
    organizationId: ctx.organization.id,
    signature,
    query: {
      metric: metric.code,
      version: definition.version,
      dimensions: resolved.dimensions,
      filters: Object.entries(resolved.filters).sort(([a], [b]) => (a < b ? -1 : 1)).map(([code, values]) => [code, [...values].sort()]),
      period,
      granularity: query.granularity,
      scope: query.scope,
      sourcePins,
      asKnownAt,
      code: [spine.version, parts.numerator.source.version, parts.denominator?.source.version ?? null, ...[...resolved.dimensionSources.values()].map(item => item.version)],
    },
    versions,
  });
  const cacheable = plan && !plan.sensitive && parts.numerator.source.cacheable !== false && parts.denominator?.source.cacheable !== false;
  const hit = cacheable ? cached<PeriodEvaluation>(key) : undefined;
  if (hit) return hit;

  const started = ctx.clock.now();
  const buckets = bucketsOf(period, query.granularity);
  const formula: Formula = { aggregation: definition.aggregation, scale: definition.scale ?? 1, unit: definition.unit, zeroDenominator: definition.zeroDenominator };

  const money = definition.unit === 'money';
  const read = async (where: ReturnType<typeof sql>, aggregate: boolean) => {
    const previousBuckets = aggregate && money
      ? buckets.map((bucket) => {
          const to = LocalDate.addDays(LocalDate.startOfMonth(bucket.to), -1);
          return { from: LocalDate.startOfMonth(to), to };
        })
      : [];
    const readPeriod = { ...period, from: previousBuckets[0]?.from ?? period.from };
    const rows = await spine.rows(ctx, { where, period: readPeriod, asKnownAt });
    const index = indexSpine(rows.filter(row => !(plan?.sensitive && row.restricted)));
    const relationshipIds = index.relationshipIds as Id[];
    const personIds = index.personIds as Id[];
    const rowsOf = (source: FactSourceRegistration) => source.rows(ctx, {
      period: readPeriod, relationshipIds, personIds, asKnownAt,
      scope: query.scope, dimensions: resolved.dimensions, filters: resolved.filters,
      ...(!plan ? { workforceBaseline: true as const } : {}),
    });
    const numerator = await rowsOf(parts.numerator.source);
    const denominator = parts.denominator?.source === parts.numerator.source ? numerator : parts.denominator ? await rowsOf(parts.denominator.source) : null;
    const dimensionSources = new Map<string, DimensionIndex>();
    for (const [code, dimension] of resolved.dimensionSources) {
      dimensionSources.set(code, indexDimension(code, await dimension.rows(ctx, { period: readPeriod, relationshipIds, asKnownAt })));
    }
    const sources = [spine, parts.numerator.source, ...(parts.denominator ? [parts.denominator.source] : [])];
    const states: { closedThrough: LocalDate | null; coverage: SourceCoverage }[] = [];
    for (const source of sources) states.push({ closedThrough: await source.closedThrough(ctx, query.scope), coverage: await source.coverage(ctx, query.scope, readPeriod) });
    return { index, numerator, denominator, dimensionSources, states, aggregate, previousBuckets };
  };
  const fetched = await withinLimit(ctx, started, async () => {
    if (!plan) return read(sql`true`, false);
    const { value } = await readAggregate(ctx, {
      ...plan.request,
      subject: spine.subject,
      subjectKind: spine.subjectKind,
      scope: plan.sensitive || resolved.organizationOnly ? plan.request.scope : null,
      describe: { metric: metric.code, version: definition.version },
      logAllClasses: plan.sensitive,
      query: ({ where, basis }) => read(where, basis === 'aggregate'),
    });
    return value;
  });

  if (money && fetched !== TIMED_OUT && parts.numerator.source.columns.currency?.role === 'dimension') {
    const filter = resolved.filters.currency;
    const currencies = new Set(fetched.numerator.map(row => row.currency)
      .filter(currency => !filter || (typeof currency === 'string' && filter.includes(currency))));
    if (currencies.size > 1) throw new HuvelaError('invalid_input', { i18nKey: 'huvela.analytics.reasons.currency_mix' });
  }

  const calculatedAt = ctx.clock.now();
  const factSources = [parts.numerator.source, ...(parts.denominator ? [parts.denominator.source] : [])];
  const explanationOf = (input: { cells: readonly MetricCell[]; partDimensions: { numerator: readonly string[]; denominator: readonly string[] }; exclusions: Explanation['exclusions']; states: readonly { closedThrough: LocalDate | null; coverage: SourceCoverage }[] | null }): Explanation => ({
    metric: {
      code: metric.code,
      version: definition.version,
      labelKey: metric.labelKey,
      formulaKey: definition.formulaKey,
      change: definition.change,
      changelogKey: definition.changelogKey,
      exclusionsKey: definition.exclusionsKey ?? null,
    },
    formula: { ...formula, numerator: measureExplanation(parts.numerator), denominator: parts.denominator ? measureExplanation(parts.denominator) : null },
    period,
    granularity: query.granularity,
    referenceDate: [parts.numerator, parts.denominator].some(part => part?.measure.window === 'reference_date') ? 'bucket_end' : null,
    knowledge: asKnownAt ? { kind: 'as_known_at', at: asKnownAt } : { kind: 'current' },
    scope: { scope: query.scope, limitedToAccess: true },
    dimensions: resolved.dimensions.map((code): DimensionExplanation => {
      const dimension = resolved.dimensionSources.get(code);
      const column = factSources.map(source => ({ source, column: source.columns[code] })).find(item => item.column?.role === 'dimension');
      const spineDimension = spine.dimensions[code];
      const from = dimension?.code ?? (spineDimension || (SPINE_DIMENSIONS as readonly string[]).includes(code) ? 'spine' : (column?.source.code ?? 'spine'));
      const labelKey = dimension?.labelKey ?? spineDimension?.labelKey ?? column?.column?.labelKey ?? `huvela.analytics.dimensions.${code}`;
      const partsOf: ('numerator' | 'denominator')[] = [];
      if (input.partDimensions.numerator.includes(code)) partsOf.push('numerator');
      if (input.partDimensions.denominator.includes(code)) partsOf.push('denominator');
      return { code, from, labelKey, parts: partsOf };
    }),
    filters: resolved.filters,
    spine: { code: spine.code, version: spine.version },
    sources: factSources.map((source, position): SourceExplanation => ({
      code: source.code,
      version: source.version,
      grain: source.grain,
      closedThrough: input.states?.[position + 1]?.closedThrough ?? null,
      completeSince: input.states?.[position + 1]?.coverage.completeSince ?? null,
      coverageNotes: input.states?.[position + 1]?.coverage.notes ?? [],
      excludesKey: source.excludesKey,
    })),
    exclusions: input.exclusions,
    provisional: input.cells.some(cell => cell.provisional),
    freshness: { calculatedAt, includesCorrections: true },
    disclosure: {
      tier: plan?.sensitive ? 'sensitive' : definition.tier,
      minimum: fetched !== TIMED_OUT && fetched.aggregate
        ? minimumOf({ family: 5, caller: definition.minimumPopulation }) * (money && definition.aggregation === 'median' ? 2 : 1)
        : definition.minimumPopulation ?? null,
    },
    kind: 'fact',
    drill: plan?.sensitive ? null : definition.drill ?? null,
  });

  if (fetched === TIMED_OUT) {
    const cells = buckets.map((bucket): MetricCell => ({
      key: JSON.stringify([bucket.key]),
      bucket: bucket.key,
      from: bucket.from,
      to: bucket.to,
      coordinates: {},
      state: 'timeout',
      value: null,
      reason: 'timeout',
      provisional: false,
      components: null,
    }));
    return { cells, explanation: explanationOf({ cells, partDimensions: { numerator: [], denominator: [] }, exclusions: [], states: null }), raw: [], aggregate: false, pins: { versions, sourcePins } };
  }

  const toPart = (part: Part, rows: Awaited<ReturnType<FactSourceRegistration['rows']>>): PipelinePart => ({
    measure: part.measure,
    source: {
      code: part.source.code,
      grain: part.source.grain,
      subject: part.source.subject as 'relationship' | 'person',
      columns: part.source.columns,
      restricted: part.source.restricted,
      ...(part.source.coverageColumn ? { coverageColumn: part.source.coverageColumn } : {}),
      rows,
    },
  });
  const pipeline = (periodBuckets: typeof buckets) => runPipeline({
    formula,
    numerator: toPart(parts.numerator, fetched.numerator),
    denominator: parts.denominator && fetched.denominator ? toPart(parts.denominator, fetched.denominator) : null,
    spine: fetched.index,
    spineValues: Object.keys(spine.dimensions),
    dimensionSources: fetched.dimensionSources,
    buckets: periodBuckets,
    dimensions: resolved.dimensions,
    filters: resolved.filters,
    scope: query.scope,
    openTier: !plan?.sensitive && !resolved.guarded,
  });
  const output = pipeline(buckets);

  const closedThrough = earliest(fetched.states.map(state => state.closedThrough));
  const completeSince = latest(fetched.states.map(state => state.coverage.completeSince));
  const minimum = definition.minimumPopulation ?? null;
  const decisions = fetched.aggregate
    ? discloseBuckets({
        output, minimum: minimumOf({ family: 5, caller: minimum }) * (money && definition.aggregation === 'median' ? 2 : 1),
        money, dominance: money && (definition.aggregation === 'sum' || definition.aggregation === 'average'),
        previous: fetched.previousBuckets.map(previous => pipeline(bucketsOf(previous, 'total')).cells),
        hasDenominator: parts.denominator !== null,
        organizationOnly: resolved.organizationOnly,
      })
    : new Map();
  const cells = output.cells.map((cell): MetricCell => {
    const base = { key: cell.key, bucket: cell.bucket.key, from: cell.bucket.from, to: cell.bucket.to, coordinates: cell.coordinates };
    const provisional = closedThrough === null || cell.bucket.to > closedThrough;
    const without = (state: CellState, reason: CellReason): MetricCell => ({ ...base, state, value: null, reason, provisional, components: null });
    if (completeSince !== null && cell.bucket.from < completeSince) return without('unavailable', 'before_cutover');
    if (fetched.aggregate && money && (provisional || cell.bucket.from !== LocalDate.startOfMonth(cell.bucket.to) || cell.bucket.to !== LocalDate.endOfMonth(cell.bucket.to)
      || (completeSince !== null && LocalDate.addMonths(cell.bucket.from, -1) < completeSince))) return without('unavailable', 'not_closed');
    if (fetched.aggregate && money && !['sum', 'average', 'median'].includes(definition.aggregation)) return without('suppressed', 'no_coverage');
    const reason = decisions.get(cell.key);
    if (reason) return without('suppressed', reason);
    // Every cell goes through `disclosure`: on the open tier only a Metric's own minimum applies.
    if (belowMinimum(cell.persons.size, minimum)) return without('suppressed', 'below_minimum');
    if (cell.value === null) return without('not_applicable', 'zero_denominator');
    return { ...base, state: 'value', value: cell.value, reason: null, provisional, components: cell.components };
  });
  const result = {
    cells, explanation: explanationOf({ cells, partDimensions: output.partDimensions, exclusions: plan?.sensitive || !plan ? [] : output.exclusions, states: fetched.states }),
    raw: plan ? [] : output.cells, aggregate: fetched.aggregate, pins: { versions, sourcePins },
  };
  return cacheable ? remember(key, Object.freeze(result)) : result;
}

export interface Evaluated {
  readonly evaluation: Evaluation;
  readonly pins: readonly EvaluationPins[];
  readonly signature: string;
  readonly requirements: readonly CoverRequest[];
  readonly subjectKind: string;
}

/** Resolves and evaluates once. Stored results require full coverage before any cells are read. */
export async function evaluateFor(ctx: OperationContext, query: EvaluateQuery, kind: 'evaluate' | 'export' | 'freeze'): Promise<Evaluated> {
  let resolved: Resolved | undefined;
  let tier: MetricDefinition['tier'] | undefined;
  try {
    resolved = resolve(query);
    const plan = await accessPlan(ctx, resolved, query);
    tier = plan.sensitive ? 'sensitive' : resolved.definition.tier;
    if (kind === 'export' && !ctx.can('huvela.insights.export')) throw new HuvelaError('no_permission', { params: { permission: 'huvela.insights.export' } });
    const scope = kind === 'evaluate' ? plan.request.scope : await accessScope(ctx, query.scope, query.period.to);
    const requested = { ...plan.request, scope: resolved.organizationOnly && !plan.sensitive ? {} : scope };
    if (kind !== 'evaluate' && !await covers(ctx, requested)) throw new HuvelaError('no_access');
    const signature = await signatureOf(ctx);
    const current = await evaluatePeriod(ctx, resolved, query, query.period, signature, plan);
    const comparison = query.compare ? comparedPeriod(query.period, query.compare) : null;
    const compared = comparison ? await evaluatePeriod(ctx, resolved, query, comparison, signature, plan) : null;
    const evaluation: Evaluation = {
      cells: current.cells, explanation: current.explanation,
      compare: compared && comparison ? { period: comparison, cells: compared.cells, explanation: compared.explanation } : null,
    };
    await logEvaluation(ctx, kind === 'export' ? 'export' : 'evaluate', query, { evaluation, tier, version: resolved.definition.version, dimensions: resolved.dimensions });
    // A viewer with only an aggregate entitlement must never reopen an unsuppressed result.
    const requirements = [current, ...(compared ? [compared] : [])].map(period => ({ ...requested, entitlement: period.aggregate ? requested.entitlement ?? null : null }));
    return { evaluation, pins: [current.pins, ...(compared ? [compared.pins] : [])], signature, requirements, subjectKind: resolved.spine.subjectKind };
  }
  catch (error) {
    if (HuvelaError.is(error)) await logEvaluation(ctx, 'refusal', query, { tier, version: resolved?.definition.version, dimensions: resolved?.dimensions });
    throw error;
  }
}

export async function evaluateMetric(ctx: OperationContext, query: EvaluateQuery): Promise<Evaluation> {
  return (await evaluateFor(ctx, query, 'evaluate')).evaluation;
}

/** Commit refusal evidence before surfacing the domain error to a top-level caller. */
const runEvaluation = defineQuery('analytics.evaluate', async (ctx, input: EvaluateQuery) => {
  try {
    return { evaluation: await evaluateMetric(ctx, input) } as const;
  }
  catch (error) {
    if (!HuvelaError.is(error)) throw error;
    return { error } as const;
  }
});

export const evaluate: Query<EvaluateQuery, Evaluation> = Object.assign(
  async (ctx: Parameters<typeof runEvaluation>[0], query: EvaluateQuery) => {
    const result = await runEvaluation(ctx, query);
    if ('error' in result) throw result.error;
    return result.evaluation;
  },
  { operation: runEvaluation.operation, kind: runEvaluation.kind },
);

/** The closed-month worker is the only consumer of this unprojected, transient intermediate. */
export async function evaluateBaselinePeriod(ctx: OperationContext, query: EvaluateQuery): Promise<PeriodEvaluation> {
  const resolved = resolve(query);
  if (resolved.definition.tier !== 'open' || resolved.guarded || resolved.metric.module !== 'people') throw refuse('guarded_metric');
  return evaluatePeriod(ctx, resolved, query, query.period, 'baseline', null);
}
