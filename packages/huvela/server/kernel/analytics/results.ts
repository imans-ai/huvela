import { and, eq } from 'drizzle-orm';
import { covers } from '../access';
import { exemptFromAudit, recordAuditEvent, writeAccessLog } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, type Context, defineCommand, defineQuery } from '../http';
import { type Id, defineSubjectKind } from '../ids';
import { isDemoOrganization } from '../seeding';
import { type EvaluateQuery, type Evaluated, type Evaluation, evaluateFor } from './evaluate';
import { actorOf, logEvaluation } from './query-log';
import { analyticsResult } from './schema';

export const analyticsResultKind = defineSubjectKind('analytics_result');

type Row = typeof analyticsResult.$inferSelect;
export type AnalyticsResult = Omit<Row, 'organizationId' | 'requirements' | 'actorKind' | 'actorId' | 'actsAsUserId'>;

function view(row: Row): AnalyticsResult {
  const { id, kind, monthEnd, reason, queries, evaluations, pins, signature, calculatedAt, createdAt, demo, officialFigure } = row;
  return { id, kind, monthEnd, reason, queries, evaluations, pins, signature, calculatedAt, createdAt, demo, officialFigure };
}

/** Internal writer: the only inputs to it are produced by the engine or its trusted month-close worker. */
export async function storeEvaluated(ctx: CommandContext, input: Pick<typeof analyticsResult.$inferInsert, 'kind' | 'monthEnd' | 'reason' | 'queries' | 'evaluations' | 'pins' | 'requirements' | 'signature' | 'officialFigure'>): Promise<AnalyticsResult | null> {
  const [row] = await ctx.tx.insert(analyticsResult).values({
    ...input,
    ...actorOf(ctx), organizationId: ctx.organization.id, createdAt: ctx.clock.now(), calculatedAt: ctx.clock.now(), demo: await isDemoOrganization(ctx),
  }).onConflictDoNothing({ target: [analyticsResult.organizationId, analyticsResult.monthEnd] }).returning();
  if (!row) return null;
  await recordAuditEvent(ctx, {
    action: 'analytics.result.stored', subject: { kind: analyticsResultKind, id: row.id },
    changes: [{ table: analyticsResult, id: row.id, fields: [analyticsResult.kind, analyticsResult.monthEnd] }],
  });
  return view(row);
}

/** CSV contains only the displayed cells and their Explanation. Escape spreadsheet formulas even
 * if a source or filter later starts returning a code with a formula prefix. */
function csvOf(evaluation: Evaluation): string {
  const encode = (value: unknown) => {
    const text = value === null ? '' : String(value);
    const safe = typeof value === 'string' && (/^\s*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) ? `'${text}` : text;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const rows: unknown[][] = [['period', 'bucket', 'from', 'to', 'coordinates', 'state', 'value', 'reason', 'provisional', 'explanation']];
  const append = (period: string, data: Pick<Evaluation, 'cells' | 'explanation'>) => {
    const explanation = JSON.stringify(data.explanation);
    for (const cell of data.cells) rows.push([period, cell.bucket, cell.from, cell.to, JSON.stringify(cell.coordinates), cell.state, cell.value, cell.reason, cell.provisional, explanation]);
  };
  append('current', evaluation);
  if (evaluation.compare) append('comparison', evaluation.compare);
  return `${rows.map(row => row.map(encode).join(',')).join('\r\n')}\r\n`;
}

function pinned(query: EvaluateQuery, evaluation: Evaluation): EvaluateQuery {
  const { metric, dimensions, filters, period, granularity, scope, knowledge } = evaluation.explanation;
  return { metric: metric.code, version: metric.version, dimensions: dimensions.map(dimension => dimension.code), filters, period, granularity, scope: scope.scope, compare: query.compare ?? null, asKnownAt: knowledge.kind === 'as_known_at' ? knowledge.at : null };
}

async function persist(ctx: CommandContext, query: EvaluateQuery, kind: 'export' | 'frozen', reason: string | null) {
  let computed: Evaluated;
  try {
    computed = await evaluateFor(ctx, query, kind === 'export' ? 'export' : 'freeze');
  }
  catch (error) {
    if (!HuvelaError.is(error)) throw error;
    exemptFromAudit(ctx, { reason: 'only refusal evidence was written' });
    return { error } as const;
  }
  const { evaluation, signature, pins, requirements, subjectKind } = computed;
  const result = await storeEvaluated(ctx, { kind, reason, queries: [pinned(query, evaluation)], evaluations: [evaluation], pins: [pins], signature, requirements });
  if (!result) throw new TypeError('An unkeyed Analytics Result must be inserted');
  if (kind === 'export') {
    await writeAccessLog(ctx, {
      access: 'export', allowedBy: { rule: 'analytics.export' }, dataClasses: requirements[0]!.classes, logAllClasses: true,
      subjects: { kind: subjectKind, ids: [], query: { metric: query.metric, version: evaluation.explanation.metric.version } },
    });
  }
  return { result, evaluation } as const;
}

const freezeResult = defineCommand('analytics.freeze', async (ctx, input: { query: EvaluateQuery; reason: string }) => {
  const reason = input.reason.trim();
  if (!reason || reason.length > 500) throw new HuvelaError('invalid_input', { i18nKey: 'huvela.analytics.errors.freeze_reason' });
  return persist(ctx, input.query, 'frozen', reason);
});

export async function freeze(ctx: Context, query: EvaluateQuery, options: { reason: string }): Promise<AnalyticsResult> {
  const outcome = await freezeResult(ctx, { query, reason: options.reason });
  if (outcome.error) throw outcome.error;
  return outcome.result;
}

const exportResult = defineCommand('analytics.export', async (ctx, query: EvaluateQuery) => persist(ctx, query, 'export', null));

/** A schedule can select whether to retain an engine evaluation, but cannot supply result cells. */
export async function evaluateScheduled(
  ctx: CommandContext,
  queries: readonly EvaluateQuery[],
  kind: 'delivery' | 'alert',
  retain: (evaluations: readonly Evaluation[]) => boolean,
): Promise<{ evaluations: readonly Evaluation[]; result: AnalyticsResult | null }> {
  const computed = await Promise.all(queries.map(query => evaluateFor(ctx, query, 'evaluate')));
  const evaluations = computed.map(({ evaluation }) => evaluation);
  if (!retain(evaluations) || !computed[0]) return { evaluations, result: null };
  const requirements = computed.flatMap(item => item.requirements);
  if (!(await Promise.all(requirements.map(item => covers(ctx, item)))).every(Boolean)) return { evaluations, result: null };
  const result = await storeEvaluated(ctx, {
    kind, reason: null, queries: queries.map((query, index) => pinned(query, computed[index]!.evaluation)),
    evaluations, pins: computed.map(item => item.pins), requirements, signature: computed[0].signature,
  });
  return { evaluations, result };
}

export async function exportAnalytics(ctx: Context, query: EvaluateQuery): Promise<{ result: AnalyticsResult; csv: string }> {
  const outcome = await exportResult(ctx, query);
  if (outcome.error) throw outcome.error;
  return { result: outcome.result, csv: csvOf(outcome.evaluation) };
}

const readResult = defineQuery('analytics.openResult', async (ctx, id: Id) => {
  const [row] = await ctx.tx.select().from(analyticsResult)
    .where(and(eq(analyticsResult.organizationId, ctx.organization.id), eq(analyticsResult.id, id)));
  if (!row) return { error: new HuvelaError('not_found') } as const;
  if (row.officialFigure) {
    for (const requirement of row.requirements) {
      if (!await covers(ctx, requirement)) return { error: new HuvelaError('no_access') } as const;
    }
    await writeAccessLog(ctx, {
      access: 'aggregate', allowedBy: { rule: 'analytics.open_result' }, dataClasses: row.requirements.flatMap(item => item.classes), logAllClasses: true,
      subjects: { kind: analyticsResultKind, ids: [id], query: { figure: row.officialFigure.code } },
    });
    return { result: view(row) } as const;
  }
  const firstQuery = row.queries[0]!;
  const firstEvaluation = row.evaluations[0]!;
  const tier = firstEvaluation.explanation.disclosure.tier;
  for (const requirement of row.requirements) {
    if (!await covers(ctx, requirement)) {
      await logEvaluation(ctx, 'refusal', firstQuery, { tier });
      return { error: new HuvelaError('no_access') } as const;
    }
  }
  await logEvaluation(ctx, 'release_read', firstQuery, { evaluation: firstEvaluation, tier });
  if (tier === 'sensitive') {
    await writeAccessLog(ctx, {
      access: 'aggregate', allowedBy: { rule: 'analytics.open_result' }, dataClasses: row.requirements[0]!.classes, logAllClasses: true,
      subjects: { kind: analyticsResultKind, ids: [], query: { metric: firstQuery.metric, version: firstQuery.version ?? null } },
    });
  }
  return { result: view(row) } as const;
});

export async function openResult(ctx: Context, id: Id): Promise<AnalyticsResult> {
  const outcome = await readResult(ctx, id);
  if (outcome.error) throw outcome.error;
  return outcome.result;
}
