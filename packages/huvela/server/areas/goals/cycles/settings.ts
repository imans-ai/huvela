import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { defineCommand, defineQuery, type OperationContext } from '../../../kernel/http';
import { defineSubjectKind, Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { DEFAULT_SETTINGS, MAX_GRACE_DAYS } from './domain/cycle';
import { cycleSettingsInput } from './inputs';
import { GOALS_CONFIGURE, refuse, requirePermission } from './kinds';
import { goalsSetting as s } from './schema';

export const goalSettingsKind = defineSubjectKind('goals_setting');
export const goalSettingsInput = z.object({
  minimumGroupSize: z.number().int().min(5).max(2147483647),
  cycleDefaults: cycleSettingsInput.partial().extend({ graceDays: z.number().int().min(0).max(MAX_GRACE_DAYS).optional() }),
});
const scope = (ctx: OperationContext) => eq(s.organizationId, ctx.organization.id);
const view = (row?: typeof s.$inferSelect) => ({ version: row?.version ?? 0,
  minimumGroupSize: row?.minimumGroupSize ?? 5, cycleDefaults: { ...DEFAULT_SETTINGS, ...row?.cycleDefaults } });

export async function readGoalSettings(ctx: OperationContext) {
  const [row] = await ctx.tx.select().from(s).where(scope(ctx));
  return view(row);
}

export const goalSettings = defineQuery('goals.settings', (ctx, _input: Record<string, never>) => {
  requirePermission(ctx, GOALS_CONFIGURE);
  return readGoalSettings(ctx);
});

export const saveGoalSettings = defineCommand('goals.saveSettings', async (ctx, raw: z.input<typeof goalSettingsInput>) => {
  requirePermission(ctx, GOALS_CONFIGURE);
  const input = goalSettingsInput.parse(raw);
  const [row] = await ctx.tx.select().from(s).where(scope(ctx)).for('update');
  ctx.expectVersion(row?.version ?? 0);
  const cycleDefaults = { ...view(row).cycleDefaults, ...input.cycleDefaults };
  const reviewer = cycleDefaults.organizationReviewerRelationshipId;
  if (reviewer && !await people(ctx).employment(ctx, { relationshipId: Id.schema.parse(reviewer) })) throw refuse('invalid_input', 'reviewer_unavailable', ['organizationReviewerRelationshipId']);
  const values = { cycleDefaults, minimumGroupSize: input.minimumGroupSize, version: (row?.version ?? 0) + 1 };
  const [saved] = row
    ? await ctx.tx.update(s).set(values).where(scope(ctx)).returning()
    : await ctx.tx.insert(s).values({ ...values, organizationId: ctx.organization.id }).onConflictDoNothing().returning();
  if (!saved) throw new HuvelaError('version_conflict');
  await recordAuditEvent(ctx, { action: 'goals.settings.saved', subject: { kind: goalSettingsKind, id: saved.id },
    changes: [{ table: s, id: saved.id, fields: [s.cycleDefaults, s.minimumGroupSize] }] });
  return view(saved);
});
