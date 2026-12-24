import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import { addBusinessDays, calendarOfRelationship } from '../../../kernel/calendar';
import { HuvelaError } from '../../../kernel/errors';
import { defineCommand, defineQuery, type OperationContext } from '../../../kernel/http';
import { defineSubjectKind, type Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { timeOffReachSetting as setting } from './schema';

export const reachSettingKind = defineSubjectKind('time_off_reach_setting');
const defaults = { workerDays: 30, managerDays: 3, version: 0 };
const scope = (ctx: OperationContext) => eq(setting.organizationId, ctx.organization.id);
const view = (row?: typeof setting.$inferSelect) => row ? { workerDays: row.workerDays, managerDays: row.managerDays, version: row.version } : defaults;
const permission = 'huvela.time_off.configure';
function requireConfigure(ctx: OperationContext) {
  if (!ctx.can(permission)) throw new HuvelaError('no_permission', { params: { permission } });
}

export const reachSettingsInput = z.object({ workerDays: z.number().int().min(0).max(365), managerDays: z.number().int().min(0).max(365) });

export async function readReachSettings(ctx: OperationContext) {
  const [row] = await ctx.tx.select().from(setting).where(scope(ctx));
  return view(row);
}

export const timeOffReachSettings = defineQuery('time-off.reachSettings', (ctx, _input: Record<string, never>) => {
  requireConfigure(ctx);
  return readReachSettings(ctx);
});

export const saveTimeOffReachSettings = defineCommand('time-off.saveReachSettings', async (ctx, raw: z.input<typeof reachSettingsInput>) => {
  requireConfigure(ctx);
  const input = reachSettingsInput.parse(raw);
  const [row] = await ctx.tx.select().from(setting).where(scope(ctx)).for('update');
  ctx.expectVersion(row?.version ?? 0);
  const values = { ...input, version: (row?.version ?? 0) + 1 };
  const [saved] = row
    ? await ctx.tx.update(setting).set(values).where(scope(ctx)).returning()
    : await ctx.tx.insert(setting).values({ ...values, organizationId: ctx.organization.id }).onConflictDoNothing().returning();
  if (!saved) throw new HuvelaError('version_conflict');
  await recordAuditEvent(ctx, { action: 'time-off.reach_setting.saved', subject: { kind: reachSettingKind, id: saved.id },
    changes: [{ table: setting, id: saved.id, fields: [setting.workerDays, setting.managerDays] }] });
  return view(saved);
});

export async function noticeReach(ctx: OperationContext, input: { relationshipId: Id; on: LocalDate; requestedBy: 'self' | 'manager' }) {
  const { workerDays, managerDays } = await readReachSettings(ctx);
  if (input.requestedBy === 'self') return { earliest: LocalDate.addDays(input.on, -workerDays), days: workerDays };
  const calendar = await calendarOfRelationship(ctx, { relationshipId: input.relationshipId, date: input.on });
  const result = await addBusinessDays(ctx, { calendar, from: input.on, days: -managerDays, dayKind: 'labour' });
  // If the pack cannot vouch for the calendar, only same-day notices can be accepted without HR.
  return { earliest: result.status === 'found' ? result.date : input.on, days: result.status === 'found' ? managerDays : 0 };
}
