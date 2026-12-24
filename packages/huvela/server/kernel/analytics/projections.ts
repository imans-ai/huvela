import { readAggregate } from '../access';
import { belowMinimum } from '../disclosure';
import { HuvelaError } from '../errors';
import { type Context, type OperationContext, defineQuery } from '../http';
import { LocalDate, TimeZone, today } from '../time';
import type { Unit } from './domain/definition';
import type { StandardScope } from './domain/explanation';
import type { Period } from './domain/periods';
import { inScope } from './domain/pipeline';
import { attritionAssumption, projectionMonths, recordedFuture, runRate, samePeriodLastYear } from './domain/projections';
import { ANALYTICS_CAPABILITY, type EvaluateQuery, type MetricCell, evaluateMetric } from './evaluate';
import { metricOf, registeredSpine } from './registry';

export type ProjectionMethod = 'recorded_future' | 'run_rate' | 'same_period_last_year';

export interface ProjectionCell extends Period {
  readonly kind: 'projection';
  readonly value: number | null;
}

export interface ProjectionSeries {
  readonly code: string;
  readonly labelKey: string;
  readonly cells: readonly ProjectionCell[];
}

export interface Projection {
  readonly method: ProjectionMethod;
  readonly metric: string;
  readonly unit: Unit;
  readonly currency: string | null;
  readonly on: LocalDate;
  readonly series: readonly ProjectionSeries[];
}

export interface ProjectionOverlayRegistration {
  readonly code: string;
  readonly metric: 'people.headcount' | 'people.fte';
  readonly labelKey?: string;
  /** Returns whole scope/month values in the Metric's unit. The owner must check its own access. */
  read(ctx: OperationContext, input: { readonly scope: StandardScope; readonly on: LocalDate; readonly months: readonly Period[] }): Promise<ReadonlyMap<LocalDate, number>>;
}

const overlays = new Map<string, ProjectionOverlayRegistration>();
const attrition = 'analytics.attrition_assumption';
const recordedMetrics = new Set(['people.headcount', 'people.fte']);
const runRateMetrics = new Set([
  'insights.absence_rate', 'time-off.vacation_days_taken',
  'worktime.overtime_band_1_hours', 'worktime.overtime_band_2_hours', 'worktime.overtime_rest_day_hours', 'worktime.overtime_holiday_hours',
  'compensation.contractual_people_cost', 'compensation.actual_people_cost', 'compensation.contractual_cost_snapshot', 'compensation.actual_cost_snapshot',
  'payroll.actual_payroll_cost', 'benefits.benefit_cost',
]);

export function registerProjectionOverlay(overlay: ProjectionOverlayRegistration): () => void {
  if (!/^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/.test(overlay.code) || overlay.code === attrition || overlays.has(overlay.code) || !recordedMetrics.has(overlay.metric)) {
    throw new TypeError(`Invalid or duplicate projection overlay: ${overlay.code}`);
  }
  overlays.set(overlay.code, overlay);
  return () => {
    if (overlays.get(overlay.code) === overlay) overlays.delete(overlay.code);
  };
}

const unavailable = () => new HuvelaError('unsupported', { i18nKey: 'huvela.insights.boards.projections.unsupported' });
const observed = (cell: MetricCell | undefined) => cell?.state === 'value' ? cell.value : null;
const closed = (cell: MetricCell) => !cell.provisional && cell.reason !== 'before_cutover' && cell.state !== 'timeout';

async function recordedStock(ctx: OperationContext, query: EvaluateQuery, months: readonly Period[], minimum: number | null) {
  const spine = registeredSpine();
  const end = months.at(-1);
  if (!spine || !end || (query.asKnownAt && !spine.supportsAsKnownAt)) throw unavailable();
  const on = query.period.to;
  const period = { from: on, to: end.to };
  const coverage = await spine.coverage(ctx, query.scope, period);
  const { value } = await readAggregate(ctx, {
    capability: ANALYTICS_CAPABILITY,
    classes: [spine.dataClass],
    subject: spine.subject,
    subjectKind: spine.subjectKind,
    describe: { metric: query.metric, method: 'recorded_future' },
    query: async ({ where }) => {
      const rows = await spine.rows(ctx, { where, period, asKnownAt: query.asKnownAt ?? null });
      const endings = new Map(rows.flatMap(row => row.ending ? [[row.relationshipId, row.ending.lastDay] as const] : []));
      const stock = rows.filter(row => !row.restricted && row.values.counts_as_headcount === 'true' && inScope(query.scope, row)
        && (row.from <= on ? (row.to === null || row.to >= on) : row.from === row.relationshipStart));
      const intervals = stock.map(row => ({
        from: row.from,
        through: endings.get(row.relationshipId) ?? null,
        value: query.metric === 'people.headcount' ? 1 : row.fullTimeEquivalent == null ? null : Number(row.fullTimeEquivalent),
      }));
      const values = recordedFuture(months, intervals);
      return values.map((value, index) => {
        const month = months[index]!;
        const population = new Set(stock.filter(row => row.from <= month.to && (endings.get(row.relationshipId) ?? month.to) >= month.to).map(row => row.personId));
        return (coverage.completeSince && coverage.completeSince > on) || belowMinimum(population.size, minimum) ? null : value;
      });
    },
  });
  return value;
}

async function historical(ctx: OperationContext, query: EvaluateQuery, method: Exclude<ProjectionMethod, 'recorded_future'>, months: readonly Period[]) {
  const month = LocalDate.startOfMonth(query.period.to);
  const period = { from: LocalDate.addMonths(month, -24), to: LocalDate.addDays(month, -1) };
  const evaluation = await evaluateMetric(ctx, { ...query, period, granularity: 'month' });
  const cells = evaluation.cells.filter(cell => Object.keys(cell.coordinates).length === 0);
  let last = cells.length - 1;
  while (last >= 0 && !closed(cells[last]!)) last -= 1;
  const history = new Map<LocalDate, number | null>();
  for (let index = last; index >= 0; index -= 1) {
    const cell = cells[index];
    if (!cell || !closed(cell) || cell.from !== LocalDate.addMonths(cells[last]!.from, index - last)) break;
    history.set(cell.from, observed(cell));
  }
  if (method === 'same_period_last_year') return samePeriodLastYear(months, history);
  const value = runRate([...history.values()].reverse());
  return months.map(() => value);
}

async function attritionFor(ctx: OperationContext, query: EvaluateQuery, values: readonly (number | null)[]) {
  if (query.metric !== 'people.headcount') throw unavailable();
  const spine = registeredSpine();
  const closedThrough = await spine?.closedThrough(ctx, query.scope);
  if (!closedThrough) return null;
  const limit = closedThrough < query.period.to ? closedThrough : LocalDate.addDays(LocalDate.startOfMonth(query.period.to), -1);
  const to = limit === LocalDate.endOfMonth(limit) ? limit : LocalDate.addDays(LocalDate.startOfMonth(limit), -1);
  const period = { from: LocalDate.addMonths(LocalDate.startOfMonth(to), -11), to };
  const input = { scope: query.scope, period, granularity: 'total', asKnownAt: query.asKnownAt ?? null } as const;
  if (input.asKnownAt) return null; // Exits currently has no as-known-at source.
  const average = (await evaluateMetric(ctx, { ...input, metric: 'people.average_headcount' })).cells[0];
  const exits = (await evaluateMetric(ctx, { ...input, metric: 'people.exits' })).cells[0];
  if (!average || !exits || !closed(average) || !closed(exits)) return null;
  const stock = observed(average);
  const left = observed(exits);
  return stock === null || left === null ? null : attritionAssumption(values, stock, left);
}

const readProjection = defineQuery('analytics.project', async (ctx, input: { query: EvaluateQuery; method: ProjectionMethod; overlayCodes: readonly string[] }): Promise<Projection> => {
  const { query, method, overlayCodes } = input;
  const metric = metricOf(query.metric);
  const definition = query.version === undefined ? metric?.versions.at(-1) : metric?.versions.find(version => version.version === query.version);
  const recorded = recordedMetrics.has(query.metric);
  const run = runRateMetrics.has(query.metric);
  const currency = query.filters?.currency?.[0] ?? null;
  const filtersOk = definition?.unit === 'money'
    ? definition.filters.includes('currency') && Object.keys(query.filters ?? {}).length === 1 && query.filters?.currency?.length === 1 && currency !== null
    : Object.keys(query.filters ?? {}).length === 0;
  if (!ctx.can(ANALYTICS_CAPABILITY)) throw new HuvelaError('no_permission');
  if (!definition || query.granularity !== 'month' || query.compare || query.dimensions?.length || definition.requiredDimensions?.length
    || query.period.to > today(ctx.clock, TimeZone.utc) || query.period.from > query.period.to || !filtersOk
    || (overlayCodes.length && method !== 'recorded_future')
    || !(method === 'recorded_future' ? recorded && definition.version === 1 : method === 'run_rate' ? run : method === 'same_period_last_year' && (recorded || run))) throw unavailable();
  const months = projectionMonths(query.period.to);
  const values = method === 'recorded_future'
    ? await recordedStock(ctx, query, months, definition.minimumPopulation ?? null)
    : await historical(ctx, query, method, months);
  const seriesOf = (code: string, labelKey: string, values: readonly (number | null)[]): ProjectionSeries => ({
    code, labelKey, cells: months.map((month, index) => ({ ...month, kind: 'projection', value: values[index] ?? null })),
  });
  const series = [seriesOf(method, `huvela.insights.boards.projections.${method}`, values)];
  for (const code of new Set(overlayCodes)) {
    if (code === attrition) {
      const adjustment = await attritionFor(ctx, query, values);
      if (adjustment) series.push(seriesOf(code, 'huvela.insights.boards.projections.attrition_assumption', adjustment));
      continue;
    }
    const overlay = overlays.get(code);
    if (overlay?.metric !== query.metric) throw unavailable();
    const points = await overlay.read(ctx, { scope: query.scope, on: query.period.to, months });
    if (points.size) series.push(seriesOf(code, overlay.labelKey ?? `huvela.insights.boards.projections.${code.split('.')[1]}`, months.map(({ from }) => points.get(from) ?? null)));
  }
  return { method, metric: query.metric, unit: definition.unit, currency, on: query.period.to, series };
});

/** Transient population projection. The period end anchors the next twelve full calendar months. */
export const project = (ctx: Context, query: EvaluateQuery, method: ProjectionMethod, overlays: readonly string[] = []) => readProjection(ctx, { query, method, overlayCodes: overlays });
