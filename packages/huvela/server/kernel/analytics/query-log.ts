import { and, count, desc, eq, gte, inArray, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { HuvelaError } from '../errors';
import { type Context, type OperationContext, defineQuery, listOf, listParams, pageWindow, periodParams } from '../http';
import { Id } from '../ids';
import { Instant, LocalDate, TimeZone } from '../time';
import type { Tier } from './domain/definition';
import type { EvaluateQuery, Evaluation } from './evaluate';
import { metricOf } from './registry';
import { LOG_KINDS, analyticsQueryLog } from './schema';

export function actorOf(ctx: Context) {
  return ctx.actor.kind === 'user'
    ? { actorKind: 'user' as const, actorId: ctx.actor.userId, actsAsUserId: null }
    : { actorKind: 'machine' as const, actorId: ctx.actor.principalId, actsAsUserId: ctx.actor.actsAsUserId ?? null };
}

type LogKind = typeof analyticsQueryLog.$inferSelect.kind;

function requireAudit(ctx: Context): void {
  if (!ctx.can('huvela.insights.audit')) throw new HuvelaError('no_permission', { params: { permission: 'huvela.insights.audit' } });
}

/** Only registered query descriptors are logged, never an error's message or unvalidated input. */
export async function logEvaluation(ctx: OperationContext, kind: LogKind, query: EvaluateQuery, input: {
  evaluation?: Evaluation;
  tier?: Tier | undefined;
  version?: number | undefined;
  dimensions?: readonly string[] | undefined;
  series?: readonly Evaluation[];
} = {}): Promise<void> {
  const metric = metricOf(query.metric);
  const version = input.version ?? query.version;
  const definition = version === undefined ? metric?.versions.at(-1) : metric?.versions.find(item => item.version === version);
  const series = input.series ?? (input.evaluation ? [input.evaluation] : []);
  const cells = series.flatMap(evaluation => [...evaluation.cells, ...(evaluation.compare?.cells ?? [])]);
  const scope = query.scope?.kind === 'organization'
    ? { kind: 'organization' as const }
    : query.scope && ['legal_entity', 'establishment', 'unit'].includes(query.scope.kind) && Id.schema.safeParse(query.scope.id).success
      ? { kind: query.scope.kind, id: query.scope.id }
      : null;
  const date = LocalDate.schema.safeParse(query.period?.to);
  await ctx.tx.insert(analyticsQueryLog).values({
    organizationId: ctx.organization.id,
    ...actorOf(ctx), kind, scope, metric: metric?.code ?? null,
    version: definition?.version ?? null, tier: input.tier ?? definition?.tier ?? null,
    referenceDate: date.success ? date.data : null,
    dimensions: (input.dimensions ?? query.dimensions ?? []).filter(code => definition?.dimensions.includes(code)),
    filters: Object.fromEntries(Object.entries(query.filters ?? {}).filter(([code]) => definition?.filters.includes(code)).map(([code, values]) => [
      code, kind === 'refusal'
        ? []
        : values.filter(value => /^[\w.-]{1,100}$/.test(value)
          && (!Id.schema.safeParse(value).success || ['legal_entity', 'establishment', 'unit'].includes(code))),
    ])),
    cellsReturned: cells.filter(cell => cell.state === 'value').length,
    cellsSuppressed: cells.filter(cell => cell.state === 'suppressed').length,
    occurredAt: ctx.clock.now(),
  });
}

export async function logReleased(ctx: OperationContext, input: {
  readonly code: string;
  readonly scope: EvaluateQuery['scope'];
  readonly referenceDate: LocalDate;
  readonly cells?: readonly { readonly state: string }[];
}): Promise<void> {
  await ctx.tx.insert(analyticsQueryLog).values({
    organizationId: ctx.organization.id, ...actorOf(ctx), kind: input.cells ? 'release_read' : 'refusal', metric: input.code,
    scope: input.scope, referenceDate: input.referenceDate, dimensions: [], filters: {}, occurredAt: ctx.clock.now(),
    cellsReturned: input.cells?.filter(cell => cell.state === 'value').length ?? 0,
    cellsSuppressed: input.cells?.filter(cell => cell.state === 'suppressed').length ?? 0,
  });
}

export const queryLog = defineQuery('analytics.queryLog', async (ctx, filter: {
  readonly metric?: string;
  readonly kind?: LogKind;
  readonly from?: Instant;
  readonly before?: Instant;
  readonly limit?: number;
}) => {
  requireAudit(ctx);
  const limit = filter.limit ?? 100;
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new HuvelaError('invalid_input');
  return ctx.tx.select().from(analyticsQueryLog).where(and(
    eq(analyticsQueryLog.organizationId, ctx.organization.id),
    filter.metric ? eq(analyticsQueryLog.metric, filter.metric) : undefined,
    filter.kind ? eq(analyticsQueryLog.kind, filter.kind) : undefined,
    filter.from ? gte(analyticsQueryLog.occurredAt, filter.from) : undefined,
    filter.before ? lt(analyticsQueryLog.occurredAt, filter.before) : undefined,
  )).orderBy(desc(analyticsQueryLog.occurredAt), desc(analyticsQueryLog.id)).limit(limit);
});

export const queryLogPageInput = z.object({ ...listParams, ...periodParams, kind: listOf(LOG_KINDS) });

/** Page over audit metadata only. Dates bound the event time in UTC, not the metric's reference date. */
export const queryLogPage = defineQuery('analytics.queryLogPage', async (ctx, input: z.output<typeof queryLogPageInput>) => {
  requireAudit(ctx);
  const { page, pageSize } = pageWindow(input);
  const log = analyticsQueryLog;
  const term = input.q?.trim().toLowerCase();
  const where = and(
    eq(log.organizationId, ctx.organization.id),
    input.kind.length ? inArray(log.kind, input.kind) : undefined,
    input.from ? gte(log.occurredAt, Instant.startOfDay(input.from, TimeZone.utc)) : undefined,
    input.to ? lt(log.occurredAt, Instant.startOfDay(LocalDate.addDays(input.to, 1), TimeZone.utc)) : undefined,
    term ? or(sql`strpos(lower(${log.metric}), ${term}) > 0`, sql`strpos(lower(${log.actorId}), ${term}) > 0`, sql`strpos(lower(${log.actsAsUserId}), ${term}) > 0`) : undefined,
  );
  const [total] = await ctx.tx.select({ total: count() }).from(log).where(where);
  const items = await ctx.tx.select({
    id: log.id, kind: log.kind, occurredAt: log.occurredAt, actorKind: log.actorKind, actorId: log.actorId, actsAsUserId: log.actsAsUserId,
    metric: log.metric, version: log.version, tier: log.tier, scope: log.scope, referenceDate: log.referenceDate,
    dimensions: log.dimensions, filters: log.filters, cellsReturned: log.cellsReturned, cellsSuppressed: log.cellsSuppressed,
  }).from(log).where(where).orderBy(desc(log.occurredAt), desc(log.id)).limit(pageSize).offset((page - 1) * pageSize);
  return {
    items: items.map(item => ({ ...item, metricLabelKey: item.metric ? metricOf(item.metric)?.labelKey ?? null : null })),
    total: total?.total ?? 0, page, pageSize,
  };
});
