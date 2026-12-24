/**
 * Operation group `alerts` of the `insights` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/insights/index.ts`), which lists one line
 * per group.
 */
import { and, desc, eq } from 'drizzle-orm';
import { accessSignature } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { insightsSchedule, type AlertTarget } from '../deliveries/schema';
import { ALERT_MANAGE, type ScheduleInput, createSchedule, ownedSchedules, publicSchedule, runSchedule, tenant, updateSchedule, viewer } from '../deliveries/schedules';
import { insightsAlertFiring } from './schema';

export { ALERT_MANAGE, alertEvaluateWork } from '../deliveries/schedules';

const templates = ['turnover', 'overtime_share', 'over_plan', 'absence_rate'].map(code => ({ code, state: 'inactive' as const, threshold: null }));

export const saveAlertRule = defineCommand('insights.saveAlertRule', (ctx, input: ScheduleInput & Extract<AlertTarget, { threshold: number }>) =>
  createSchedule(ctx, input, { comparison: input.comparison, threshold: input.threshold, ...(input.coordinates ? { coordinates: input.coordinates } : {}), openTask: input.openTask === true }));

/** Owners on a validated quota's audience schedule it without turning the figure into a Metric. */
export const scheduleQuotaAlert = defineCommand('insights.scheduleQuotaAlert', (ctx, input: Omit<ScheduleInput, 'viewId'> & Extract<AlertTarget, { figure: unknown }>) => {
  if (!['obligations.disability_quota', 'obligations.apprentice_quota'].includes(input.figure.code)) throw new HuvelaError('invalid_input');
  return createSchedule(ctx, input, { figure: input.figure });
});

async function reached(ctx: OperationContext, id: Id, lock = false) {
  const user = viewer(ctx, 'huvela.insights.view');
  const query = ctx.tx.select().from(insightsSchedule).where(and(tenant(ctx), eq(insightsSchedule.kind, 'alert'), eq(insightsSchedule.id, id)));
  const [row] = await (lock ? query.for('update') : query);
  if (!row || !((row.owner === user && ctx.can(ALERT_MANAGE)) || row.recipientUserIds.includes(user))) throw new HuvelaError('not_found');
  const recipient = Object.hasOwn(row.recipients, user) ? row.recipients[user] : null;
  const own = recipient?.signature === await accessSignature(ctx) ? recipient : null;
  return { row, user, own };
}

export const alertRules = defineQuery('insights.alertRules', async (ctx, _input: Record<string, never>) => ({ rules: await ownedSchedules(ctx, 'alert'), templates }));
export const alertRule = defineQuery('insights.alertRule', async (ctx, id: Id) => {
  const { row, user, own } = await reached(ctx, id);
  const firings = await ctx.tx.select({ id: insightsAlertFiring.id, periodEnd: insightsAlertFiring.periodEnd, resultId: insightsAlertFiring.resultId })
    .from(insightsAlertFiring).where(and(eq(insightsAlertFiring.organizationId, ctx.organization.id), eq(insightsAlertFiring.ruleId, row.id), eq(insightsAlertFiring.recipientUserId, user)))
    .orderBy(desc(insightsAlertFiring.periodEnd)).limit(100);
  const manages = row.owner === user && ctx.can(ALERT_MANAGE);
  return { ...publicSchedule(row), viewId: manages ? row.viewId : null, alert: manages ? row.alert : null, recipientUserIds: manages ? row.recipientUserIds : [],
    condition: own?.condition ?? 'unavailable', handling: own?.handling ?? 'unacknowledged', firings: own ? firings : [] };
});

async function handle(ctx: CommandContext, id: Id, handling: 'snoozed' | 'acknowledged') {
  const { row, user, own } = await reached(ctx, id, true);
  ctx.expectVersion(row.version);
  if (!own || own.condition !== 'firing') throw new HuvelaError('invalid_input');
  const updated = await updateSchedule(ctx, row, { recipients: { ...row.recipients, [user]: {
    ...own, handling, snoozedThrough: handling === 'snoozed' ? row.periodEnd : undefined,
  } } }, handling);
  return publicSchedule(updated);
}

export const acknowledgeAlert = defineCommand('insights.acknowledgeAlert', (ctx, id: Id) => handle(ctx, id, 'acknowledged'));
export const snoozeAlert = defineCommand('insights.snoozeAlert', (ctx, id: Id) => handle(ctx, id, 'snoozed'));
export const evaluateAlert = (ctx: Parameters<typeof runSchedule>[0], input: Parameters<typeof runSchedule>[1]) => runSchedule(ctx, input, 'alert');
