/**
 * Pulse Series: a published Survey asked again every `cadenceDays` (at least 14). A Round of a
 * Series counts as a pulse for the fatigue rule, and a Series that repeats more often than every 90
 * days needs larger Reporting Groups.
 *
 * - `saveSeries(ctx, { seriesId?, surveyId, cadenceDays })` creates one or changes its cadence; it
 *   also makes a paused Series active again. Send `If-Match` when changing one.
 * - `pauseSeries(ctx, { seriesId })`: no new Round of it is scheduled until it is saved again.
 *
 * Journey and open-channel Series manage their own windows.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { assertEditableSurvey, findSurvey } from '../surveys/surveys';
import { CLIMATE_MANAGE, CLIMATE_VIEW, actorLabel, notFound, refuse, requirePermission } from '../surveys/kinds';
import { seriesKind } from './kinds';
import { type SeriesState, climateSeries } from './schema';

export const MIN_CADENCE_DAYS = 14;
const MAX_CADENCE_DAYS = 366;

export interface SeriesView {
  readonly id: Id;
  readonly surveyId: Id;
  readonly kind: 'pulse' | 'journey' | 'open_channel';
  readonly cadenceDays: number | null;
  readonly state: SeriesState;
  readonly version: number;
}

const viewOf = (row: typeof climateSeries.$inferSelect): SeriesView => ({
  id: row.id,
  surveyId: row.surveyId,
  kind: row.kind,
  cadenceDays: row.cadenceDays,
  state: row.state,
  version: row.version,
});

async function findSeries(ctx: OperationContext, id: Id) {
  const [row] = await ctx.tx.select().from(climateSeries)
    .where(and(eq(climateSeries.organizationId, ctx.organization.id), eq(climateSeries.id, id)))
    .for('update');
  if (!row) throw notFound('climate_series');
  return row;
}

export const saveSeries = defineCommand('climate.saveSeries', async (ctx, input: { seriesId?: Id | null; surveyId: Id; cadenceDays: number }): Promise<SeriesView> => {
  requirePermission(ctx, CLIMATE_MANAGE);
  if (!Number.isInteger(input.cadenceDays) || input.cadenceDays < MIN_CADENCE_DAYS || input.cadenceDays > MAX_CADENCE_DAYS) {
    throw refuse('invalid_input', 'cadence_days', ['cadenceDays'], { minimum: MIN_CADENCE_DAYS });
  }
  const survey = await findSurvey(ctx, input.surveyId);
  await assertEditableSurvey(ctx, survey.id);
  if (survey.state === 'archived') throw refuse('domain_rule_violated', 'survey_archived', ['surveyId']);
  const now = ctx.clock.now();
  if (input.seriesId) {
    const current = await findSeries(ctx, input.seriesId);
    ctx.expectVersion(current.version);
    if (current.kind !== 'pulse') throw refuse('invalid_input', 'series_kind', ['seriesId']);
    if (current.surveyId !== survey.id) throw refuse('invalid_input', 'series_other_survey', ['surveyId']);
    const [row] = await ctx.tx.update(climateSeries)
      .set({ cadenceDays: input.cadenceDays, state: 'active', savedAt: now, savedBy: actorLabel(ctx), version: current.version + 1 })
      .where(eq(climateSeries.id, current.id))
      .returning();
    await recordAuditEvent(ctx, {
      action: 'climate.series.saved',
      subject: { kind: seriesKind, id: current.id },
      changes: [{ table: climateSeries, id: current.id, fields: [{ column: climateSeries.cadenceDays, from: current.cadenceDays, to: input.cadenceDays }, { column: climateSeries.state, from: current.state, to: 'active' }] }],
    });
    return viewOf(row!);
  }
  const [row] = await ctx.tx.insert(climateSeries).values({
    organizationId: ctx.organization.id,
    surveyId: survey.id,
    cadenceDays: input.cadenceDays,
    savedAt: now,
    savedBy: actorLabel(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'climate.series.created',
    subject: { kind: seriesKind, id: row!.id },
    changes: [{ table: climateSeries, id: row!.id, fields: [{ column: climateSeries.cadenceDays, to: input.cadenceDays }] }],
  });
  return viewOf(row!);
});

export const pauseSeries = defineCommand('climate.pauseSeries', async (ctx, input: { seriesId: Id }): Promise<SeriesView> => {
  requirePermission(ctx, CLIMATE_MANAGE);
  const current = await findSeries(ctx, input.seriesId);
  ctx.expectVersion(current.version);
  if (current.kind === 'open_channel') throw refuse('domain_rule_violated', 'open_channel_fixed');
  if (current.state === 'paused') throw refuse('domain_rule_violated', 'series_paused');
  const [row] = await ctx.tx.update(climateSeries).set({ state: 'paused', version: current.version + 1 }).where(eq(climateSeries.id, current.id)).returning();
  await recordAuditEvent(ctx, {
    action: 'climate.series.paused',
    subject: { kind: seriesKind, id: current.id },
    changes: [{ table: climateSeries, id: current.id, fields: [{ column: climateSeries.state, from: 'active', to: 'paused' }] }],
  });
  return viewOf(row!);
});

/** The Series of a Survey. */
export const surveySeries = defineQuery('climate.surveySeries', async (ctx, input: { surveyId: Id }): Promise<readonly SeriesView[]> => {
  requirePermission(ctx, CLIMATE_VIEW);
  const rows = await ctx.tx.select().from(climateSeries)
    .where(and(eq(climateSeries.organizationId, ctx.organization.id), eq(climateSeries.surveyId, input.surveyId), eq(climateSeries.kind, 'pulse')));
  return rows.map(viewOf);
});
