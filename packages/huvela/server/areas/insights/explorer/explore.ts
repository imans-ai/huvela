import { z } from 'zod';
import {
  CELL_CAP, GRANULARITIES, MAX_DIMENSIONS, MAX_FILTERS, type EvaluateQuery, type Evaluation,
  catalogue, comparedPeriod, evaluate, evaluationShape, export as exportAnalytics, freeze,
} from '../../../kernel/analytics';
import { HuvelaError } from '../../../kernel/errors';
import { type Context, type OperationContext, type Query, defineCommand, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { listEstablishments, listLegalEntities } from '../../../kernel/structure';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { unitTree } from '../../org';

export const EXPLORE = 'huvela.insights.explore';
export const SHARE = 'huvela.insights.views_share';

const code = z.string().regex(/^[a-z][a-z0-9_.-]{0,99}$/);
const scopeSchema = z.union([
  z.object({ kind: z.literal('organization') }).strict(),
  z.object({ kind: z.enum(['legal_entity', 'establishment', 'unit']), id: Id.schema }).strict(),
]);

export const explorerQuerySchema = z.object({
  metrics: z.array(code).min(1).max(2),
  dimensions: z.array(code).max(20).optional(),
  filters: z.record(code, z.array(z.string().min(1).max(120)).min(1).max(100)).optional(),
  period: z.object({ from: LocalDate.schema, to: LocalDate.schema }).strict(),
  granularity: z.enum(GRANULARITIES),
  scope: scopeSchema,
  compare: z.union([z.enum(['previous_period', 'same_period_last_year']), z.object({ scope: scopeSchema }).strict()]).nullish(),
  display: z.enum(['table', 'line', 'bar']),
}).strict();

export interface ExplorerQuery extends Omit<z.infer<typeof explorerQuerySchema>, 'metrics' | 'dimensions' | 'filters'> {
  readonly metrics: readonly string[];
  readonly dimensions?: readonly string[];
  readonly filters?: Readonly<Record<string, readonly string[]>>;
}

export interface Exploration {
  readonly display: ExplorerQuery['display'];
  readonly series: readonly { readonly metric: string; readonly current: Evaluation; readonly comparison: Evaluation['compare'] }[];
}

export function refuse(rule: string, params: Record<string, string | number> = {}): HuvelaError {
  return new HuvelaError('invalid_input', { i18nKey: `huvela.insights.explorer.errors.${rule}`, params });
}

export function requirePermission(ctx: Context, permission: typeof EXPLORE | typeof SHARE | 'huvela.insights.export' = EXPLORE): void {
  if (!ctx.can(permission)) throw new HuvelaError('no_permission', { params: { permission } });
}

const person = /^(?:person|people|worker|employee|relationship|employment_relationship|host_user|user)(?:_ids?|_keys?|_names?)?$/;
// Sex as in documents and age bands are Guarded Dimensions (ADR 0161), not blanket refusals.
const protectedDimension = /^(?:protected|race|ethnicity|religion|disability|sexual_orientation)(?:_|$)/;

function countBuckets({ from, to }: EvaluateQuery['period'], granularity: EvaluateQuery['granularity']): number {
  if (granularity === 'total') return 1;
  const first = LocalDate.parts(from);
  const last = LocalDate.parts(to);
  const months = granularity === 'month' ? 1 : granularity === 'quarter' ? 3 : 12;
  return (last.year - first.year) * (12 / months) + Math.floor((last.month - 1) / months) - Math.floor((first.month - 1) / months) + 1;
}

export function explorationPlan(input: ExplorerQuery) {
  if (input.dimensions && input.dimensions.length > MAX_DIMENSIONS) throw refuse('dimensions');
  if (Object.keys(input.filters ?? {}).length > MAX_FILTERS) throw refuse('filters');
  const parsed = explorerQuerySchema.safeParse(input);
  if (!parsed.success) throw refuse('shape');
  const query = parsed.data;
  const { metrics, compare, display, ...coordinates } = query;
  if (new Set(metrics).size !== metrics.length) throw refuse('shape');
  for (const code of [...(coordinates.dimensions ?? []), ...Object.keys(coordinates.filters ?? {})]) {
    const name = code.split('.').at(-1)!;
    if (person.test(name)) throw refuse('person');
    if (protectedDimension.test(name)) throw refuse('protected');
  }
  if (compare && typeof compare === 'object' && (compare.scope.kind !== query.scope.kind || compare.scope.kind === 'organization'
    || ('id' in query.scope && compare.scope.id === query.scope.id))) throw refuse('comparison_scope');
  if (query.period.to < query.period.from) throw refuse('shape');

  let comparisonPeriod = query.period;
  try {
    if (typeof compare === 'string') comparisonPeriod = comparedPeriod(query.period, compare);
  }
  catch {
    throw refuse('shape');
  }
  const minimum = metrics.length * (countBuckets(query.period, query.granularity) + (compare ? countBuckets(comparisonPeriod, query.granularity) : 0));
  if (minimum > CELL_CAP) throw refuse('cells', { cap: CELL_CAP });

  const plans = metrics.map((metric) => {
    const main: EvaluateQuery = { ...coordinates, metric, compare: typeof compare === 'string' ? compare : null };
    const shape = evaluationShape(main);
    for (const filter of Object.keys(query.filters ?? {})) if (!shape.openFilters.includes(filter)) throw refuse('open_filters');
    const current = { ...main, version: shape.version };
    const other = compare && typeof compare === 'object' ? { ...current, scope: compare.scope } : null;
    return { current, other, ...shape };
  });
  if (new Set(plans.map(({ grain }) => grain)).size > 1) throw refuse('grain');
  return { query, plans, display, versions: Object.fromEntries(plans.map(({ current, version }) => [current.metric, version])) };
}

export async function evaluateExploration(ctx: OperationContext, input: ExplorerQuery, plan = explorationPlan(input)): Promise<Exploration> {
  const series: Exploration['series'][number][] = [];
  let cells = 0;
  for (const { current, other } of plan.plans) {
    const result = await evaluate(ctx, current);
    const alternative = other ? await evaluate(ctx, other) : null;
    const comparison = alternative ? { period: other!.period, cells: alternative.cells, explanation: alternative.explanation } : result.compare;
    cells += result.cells.length + (comparison?.cells.length ?? 0);
    if (cells > CELL_CAP) throw refuse('cells', { cap: CELL_CAP });
    series.push({ metric: current.metric, current: { ...result, compare: null }, comparison });
  }
  return { display: plan.display, series };
}

// An engine refusal records decision metadata. Commit that log before returning the error.
const run = defineQuery('insights.explore', async (ctx, input: ExplorerQuery) => {
  requirePermission(ctx);
  try {
    return { result: await evaluateExploration(ctx, input) } as const;
  }
  catch (error) {
    if (!HuvelaError.is(error)) throw error;
    return { error } as const;
  }
});

export const explore: Query<ExplorerQuery, Exploration> = Object.assign(async (ctx: Context, input: ExplorerQuery) => {
  const outcome = await run(ctx, input);
  if ('error' in outcome) throw outcome.error;
  return outcome.result;
}, { operation: run.operation, kind: run.kind });

export const explorerOptions = defineQuery('insights.explorerOptions', async (ctx, _input: Record<string, never>) => {
  requirePermission(ctx);
  const catalogueView = await catalogue(ctx, {});
  const on = Instant.inZone(ctx.clock.now(), TimeZone.utc).date;
  const metrics = catalogueView.metrics.flatMap(({ code, labelKey, dimensions }) => {
    try {
      const { openFilters: filters, grain } = evaluationShape({ metric: code, scope: { kind: 'organization' }, period: { from: on, to: on }, granularity: 'total' });
      return [{ code, labelKey, dimensions: dimensions.filter((dimension) => {
        const name = dimension.split('.').at(-1)!;
        return !person.test(name) && !protectedDimension.test(name);
      }), filters, grain }];
    }
    catch (error) {
      if (!HuvelaError.is(error)) throw error;
      return [];
    }
  });
  const entities = await listLegalEntities(ctx, { includeInactive: true });
  const sites = await listEstablishments(ctx, { includeInactive: true });
  const org = await unitTree(ctx, {});
  return {
    metrics,
    legalEntities: entities.map(({ id, displayName }) => ({ id, label: displayName })),
    establishments: sites.map(({ id, attributes, legalEntityName }) => ({ id, label: attributes?.name ?? legalEntityName })),
    units: org.units.map(({ id, name }) => ({ id, label: name })),
  };
});

export const retainExploration = defineCommand('insights.retainExploration', async (ctx, input: {
  query: ExplorerQuery; mode: 'freeze' | 'export'; reason?: string;
}) => {
  requirePermission(ctx);
  requirePermission(ctx, 'huvela.insights.export');
  const plan = explorationPlan(input.query);
  await evaluateExploration(ctx, input.query, plan);
  const items: { id: Id; metric: string; csv?: string }[] = [];
  for (const { current, other } of plan.plans) {
    for (const query of other ? [current, other] : [current]) {
      if (input.mode === 'export') {
        const { result, csv } = await exportAnalytics(ctx, query);
        items.push({ id: result.id, metric: query.metric, csv });
      }
      else {
        const result = await freeze(ctx, query, { reason: input.reason ?? '' });
        items.push({ id: result.id, metric: query.metric });
      }
    }
  }
  return { items };
});
