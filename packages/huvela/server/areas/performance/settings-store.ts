import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../kernel/audit';
import { HuvelaError } from '../../kernel/errors';
import { defineCommand, type OperationContext } from '../../kernel/http';
import { defineSubjectKind } from '../../kernel/ids';
import { CADENCES } from './meetings/domain/series';
import { performanceSetting as s } from './settings-table';
import { PERFORMANCE_CONFIGURE, requirePermission } from './templates/common';

export const performanceSettingsKind = defineSubjectKind('performance_setting');
export const reminders = ['standard', 'light', 'off'] as const;
export const performanceSettingsInput = z.object({
  reminder: z.enum(reminders), cutoffDays: z.number().int().min(0).max(365),
  acknowledgementDays: z.number().int().min(1).max(365), contestDays: z.number().int().min(5).max(30),
  raterLimit: z.number().int().min(1).max(1000), crossEntityRaters: z.boolean(), cadence: z.enum(CADENCES),
  agendaTemplates: z.array(z.object({ title: z.string().trim().min(1).max(120), topics: z.array(z.string().trim().min(1).max(300)).min(1).max(20) })).max(30),
});
export type PerformanceDefaults = z.output<typeof performanceSettingsInput>;
export const performanceDefaults: PerformanceDefaults = { reminder: 'standard', cutoffDays: 7, acknowledgementDays: 15, contestDays: 15,
  raterLimit: 8, crossEntityRaters: true, cadence: 'biweekly', agendaTemplates: [] };
const org = (ctx: OperationContext) => eq(s.organizationId, ctx.organization.id);

export async function performanceDefaultsOf(ctx: OperationContext) {
  const [row] = await ctx.tx.select().from(s).where(org(ctx));
  return { version: row?.version ?? 0, defaults: { ...performanceDefaults, ...row?.defaults } };
}

export const savePerformanceSettings = defineCommand('performance.saveSettings', async (ctx, input: z.input<typeof performanceSettingsInput>) => {
  requirePermission(ctx, PERFORMANCE_CONFIGURE);
  const defaults = performanceSettingsInput.parse(input);
  const [previous] = await ctx.tx.select().from(s).where(org(ctx)).for('update');
  ctx.expectVersion(previous?.version ?? 0);
  const [saved] = previous
    ? await ctx.tx.update(s).set({ defaults, version: previous.version + 1 }).where(org(ctx)).returning()
    : await ctx.tx.insert(s).values({ organizationId: ctx.organization.id, defaults }).onConflictDoNothing().returning();
  if (!saved) throw new HuvelaError('version_conflict');
  await recordAuditEvent(ctx, { action: 'performance.settings.saved', subject: { kind: performanceSettingsKind, id: saved.id },
    changes: [{ table: s, id: saved.id, fields: [s.defaults] }] });
  return { version: saved.version, defaults };
});
