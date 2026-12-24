/**
 * The catalogue: every registered Metric with its owner, formula,
 * tier, sources and version history, and the Released Cells laid beside them; a single Definition
 * in full; and the fixture check, which evaluates each Metric's fixture over the data of the
 * Organization it runs in (the demo story in CI) and says which ones do not match. These are
 * definitions, not data: nothing here reads a person's facts except the fixture check, which
 * evaluates like any viewer.
 */
import { HuvelaError } from '../errors';
import { defineQuery } from '../http';
import type { LocalDate } from '../time';
import { type Additivity, type Aggregation, type MetricDefinition, type Tier, type Unit, measuresOf } from './domain/definition';
import { evaluateMetric } from './evaluate';
import { type RegisteredMetric, metricOf, registeredMetrics, registeredReleasedCells } from './registry';

export interface VersionView {
  readonly version: number;
  readonly change: 'compatible' | 'breaking';
  readonly changelogKey: string;
}

export interface DefinitionView extends VersionView {
  readonly code: string;
  readonly owner: string;
  readonly labelKey: string;
  readonly formulaKey: string;
  readonly aggregation: Aggregation;
  readonly unit: Unit;
  readonly scale: number;
  readonly additivity: Additivity;
  readonly tier: Tier;
  readonly capability: string | null;
  readonly minimumPopulation: number | null;
  readonly dimensions: readonly string[];
  readonly filters: readonly string[];
  readonly sources: readonly string[];
  readonly exclusionsKey: string | null;
  readonly drill: string | null;
  readonly versions: readonly VersionView[];
}

export interface ReleasedCellsEntry {
  readonly code: string;
  readonly owner: string;
  readonly labelKey: string;
}

function view(metric: RegisteredMetric, definition: MetricDefinition): DefinitionView {
  const { numerator, denominator } = measuresOf(definition);
  return {
    code: metric.code,
    owner: metric.module,
    labelKey: metric.labelKey,
    version: definition.version,
    change: definition.change,
    changelogKey: definition.changelogKey,
    formulaKey: definition.formulaKey,
    aggregation: definition.aggregation,
    unit: definition.unit,
    scale: definition.scale ?? 1,
    additivity: definition.additivity,
    tier: definition.tier,
    capability: definition.capability ?? null,
    minimumPopulation: definition.minimumPopulation ?? null,
    dimensions: definition.dimensions,
    filters: definition.filters,
    sources: [...new Set([numerator.source, ...(denominator ? [denominator.source] : [])])],
    exclusionsKey: definition.exclusionsKey ?? null,
    drill: definition.drill ?? null,
    versions: metric.versions.map(item => ({ version: item.version, change: item.change, changelogKey: item.changelogKey })),
  };
}

const byCode = (a: { code: string }, b: { code: string }) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);

/** Every Metric at its latest Definition, and every set of Released Cells, by code. */
export const catalogue = defineQuery('analytics.catalogue', async (_ctx, _input: Record<string, never>): Promise<{ metrics: readonly DefinitionView[]; releasedCells: readonly ReleasedCellsEntry[] }> => ({
  metrics: registeredMetrics().map(metric => view(metric, metric.versions.at(-1)!)).sort(byCode),
  releasedCells: registeredReleasedCells().map(item => ({ code: item.code, owner: item.code.split('.')[0]!, labelKey: item.labelKey })).sort(byCode),
}));

/** One Metric Definition: the latest, or the version asked. */
export const definition = defineQuery('analytics.definition', async (_ctx, input: { metric: string; version?: number }): Promise<DefinitionView> => {
  const metric = metricOf(input.metric);
  const found = metric && (input.version === undefined ? metric.versions.at(-1) : metric.versions.find(item => item.version === input.version));
  if (!metric || !found) throw new HuvelaError('not_found', { params: { subject: 'metric' }, message: `analytics: no Metric ${input.metric} ${input.version ?? ''}` });
  return view(metric, found);
});

export interface FixtureCheck {
  readonly metric: string;
  readonly version: number;
  readonly expected: number;
  /** The Organization's total cell, or `null` when it had no value. */
  readonly actual: number | null;
  readonly matches: boolean;
}

/**
 * Evaluates the fixture of every Metric's latest Definition (or of the Metrics named) at the
 * Organization's scope, from the date the demo story is read on, and compares the total with the
 * expected value. A Metric whose fixture does not match is a failed check in CI.
 */
export const checkMetricFixtures = defineQuery('analytics.checkMetricFixtures', async (ctx, input: { on: LocalDate; metrics?: readonly string[] }): Promise<readonly FixtureCheck[]> => {
  const checks: FixtureCheck[] = [];
  const wanted = input.metrics ? input.metrics.map(code => metricOf(code)).filter((item): item is RegisteredMetric => item !== null) : registeredMetrics();
  for (const metric of [...wanted].sort(byCode)) {
    const latest = metric.versions.at(-1)!;
    const fixture = latest.fixture.query(input.on);
    const evaluation = await evaluateMetric(ctx, {
      metric: metric.code,
      version: latest.version,
      period: fixture.period,
      granularity: fixture.granularity ?? 'total',
      filters: fixture.filters ?? {},
      scope: { kind: 'organization' },
    });
    const total = evaluation.cells.filter(cell => Object.keys(cell.coordinates).length === 0).at(-1);
    const actual = total?.state === 'value' ? total.value : null;
    checks.push({ metric: metric.code, version: latest.version, expected: latest.fixture.expected, actual, matches: actual !== null && Math.abs(actual - latest.fixture.expected) < 1e-6 });
  }
  return checks;
});
