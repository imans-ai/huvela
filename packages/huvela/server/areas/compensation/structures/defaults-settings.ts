import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { defineCommand, defineQuery, type OperationContext } from '../../../kernel/http';
import { defineSubjectKind, Id } from '../../../kernel/ids';
import { listLegalEntities } from '../../../kernel/structure';
import { compensationSetting as setting } from './schema';

export const compensationSettingKind = defineSubjectKind('compensation_setting');
export const overBudgetModes = ['warn', 'require_exception_stage', 'block'] as const;
const template = z.object({ title: z.string().trim().max(160), introduction: z.string().trim().max(1000), closing: z.string().trim().max(1000) });
export const compensationSettingsInput = z.object({
  overBudget: z.enum(overBudgetModes), minimum: z.number().int().min(5).max(1000),
  managerEntities: z.array(Id.schema).max(500), letter: template,
});
const defaults: typeof setting.$inferSelect.settings = { overBudget: 'require_exception_stage', minimum: 5, managerEntities: [], letter: { title: '', introduction: '', closing: '' } };
const scope = (ctx: OperationContext) => eq(setting.organizationId, ctx.organization.id);
const permission = 'huvela.compensation.configure';
function requireConfigure(ctx: OperationContext) {
  if (!ctx.can(permission)) throw new HuvelaError('no_permission', { params: { permission } });
}

export async function readCompensationSettings(ctx: OperationContext) {
  const [row] = await ctx.tx.select().from(setting).where(scope(ctx));
  return row ? { ...row.settings, version: row.version } : { ...defaults, version: 0 };
}

export const compensationSettings = defineQuery('compensation.settings', async (ctx, _input: Record<string, never>) => {
  requireConfigure(ctx);
  const entities = await listLegalEntities(ctx, { includeInactive: true });
  return { ...await readCompensationSettings(ctx), entities: entities.map(({ id, legalName }) => ({ id, name: legalName })) };
});

export const saveCompensationSettings = defineCommand('compensation.saveSettings', async (ctx, raw: z.input<typeof compensationSettingsInput>) => {
  requireConfigure(ctx);
  const input = compensationSettingsInput.parse(raw);
  const [row] = await ctx.tx.select().from(setting).where(scope(ctx)).for('update');
  ctx.expectVersion(row?.version ?? 0);
  if (input.minimum < (row?.settings.minimum ?? defaults.minimum)) throw new HuvelaError('invalid_input', { i18nKey: 'huvela.compensation.settings.raiseOnly' });
  const entityIds = new Set((await listLegalEntities(ctx, { includeInactive: true })).map(entity => entity.id));
  if (input.managerEntities.some(id => !entityIds.has(id))) throw new HuvelaError('invalid_input');
  const values = { settings: { ...input, managerEntities: [...new Set(input.managerEntities)] }, version: (row?.version ?? 0) + 1 };
  const [saved] = row
    ? await ctx.tx.update(setting).set(values).where(scope(ctx)).returning()
    : await ctx.tx.insert(setting).values({ ...values, organizationId: ctx.organization.id }).onConflictDoNothing().returning();
  if (!saved) throw new HuvelaError('version_conflict');
  await recordAuditEvent(ctx, { action: 'compensation.settings.saved', subject: { kind: compensationSettingKind, id: saved.id },
    changes: [{ table: setting, id: saved.id, fields: [setting.settings] }] });
  return { ...saved.settings, version: saved.version };
});
