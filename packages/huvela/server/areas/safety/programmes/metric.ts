import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { covers } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand, defineQuery, type OperationContext } from '../../../kernel/http';
import { permission, rule, safetyRecordKind, tenant } from '../exposure/store';
import { consequences } from '../occurrences/ports';
import { safetyMetricSetting as setting } from './schema';

const CONFIGURE = 'huvela.safety.configure';
const definition = z.object({ multiplier: z.number().positive(), consequences: z.array(z.enum(consequences)).min(1).max(consequences.length),
  commuting: z.boolean(), thirdParties: z.boolean(), deaths: z.boolean() });
export const metricSettingInput = definition.extend({ reason: z.string().trim().min(1).max(1000) });

async function requireConfiguration(ctx: OperationContext) {
  permission(ctx, CONFIGURE);
  if (ctx.actor.kind !== 'machine' && !await covers(ctx, { capability: CONFIGURE, scope: {}, classes: [] })) rule('safety_metric_scope', 'no_access');
}

export async function configuredMetric(ctx: OperationContext) {
  return (await ctx.tx.select().from(setting).where(tenant(ctx, setting)))[0];
}

export const safetyMetricSettings = defineQuery('safety.metricSettings', async (ctx, _input: Record<string, never>) => {
  await requireConfiguration(ctx);
  const row = await configuredMetric(ctx);
  return { definition: row?.definition ?? null, version: row?.version ?? null };
});

export async function writeSafetyMetric(ctx: CommandContext, raw: z.infer<typeof metricSettingInput>) {
  const parsed = metricSettingInput.safeParse(raw);
  if (!parsed.success) rule('safety_metric_definition', 'invalid_input');
  const { reason, ...fields } = parsed.data;
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`safety.metric:${ctx.organization.id}`}, 0))`);
  const previous = await configuredMetric(ctx);
  ctx.expectVersion(previous?.version ?? 0);
  const version = (previous?.version ?? 0) + 1;
  const values = { definition: { ...fields, consequences: [...new Set(fields.consequences)], key: 'organization' }, version };
  const [row] = await ctx.tx.insert(setting).values({ ...values, organizationId: ctx.organization.id })
    .onConflictDoUpdate({ target: setting.organizationId, set: values }).returning();
  await recordAuditEvent(ctx, { action: 'safety.metric.saved', subject: { kind: safetyRecordKind, id: row!.id }, reason,
    changes: [{ table: setting, id: row!.id, fields: [{ column: setting.definition, from: previous ? JSON.stringify(previous.definition) : null, to: JSON.stringify(values.definition) }] }] });
  return { version };
}

export const saveSafetyMetric = defineCommand('safety.saveMetric', async (ctx, raw: z.infer<typeof metricSettingInput>) => {
  await requireConfiguration(ctx);
  return writeSafetyMetric(ctx, raw);
});
