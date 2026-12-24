/**
 * The Organization's equipment settings: the grace period after an expected return before a
 * `not_returned` occurrence opens (default 10 days), and the shipping instructions a remote leaver
 * sees. Read with defaults when nothing was saved.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { DEFAULT_GRACE_DAYS } from './domain/model';
import { noPermission, refuse } from './errors';
import { ASSETS_CONFIGURE, ASSETS_VIEW, SELF_USE, assetsSettingsKind } from './kinds';
import { assetsSettings } from './schema';
import { text } from './shared';

export interface EquipmentSettingsView {
  readonly graceDays: number;
  readonly shippingInstructions: string | null;
  readonly version: number;
}

/** The settings, or the defaults with version 0 when none were saved. */
export async function settingsOf(ctx: OperationContext): Promise<EquipmentSettingsView> {
  const [row] = await ctx.tx.select().from(assetsSettings).where(eq(assetsSettings.organizationId, ctx.organization.id));
  return row
    ? { graceDays: row.graceDays, shippingInstructions: row.shippingInstructions, version: row.version }
    : { graceDays: DEFAULT_GRACE_DAYS, shippingInstructions: null, version: 0 };
}

export const equipmentSettings = defineQuery('assets.equipmentSettings', async (ctx, _input: Record<string, never>): Promise<EquipmentSettingsView> => {
  if (!ctx.can(ASSETS_VIEW) && !ctx.can(ASSETS_CONFIGURE) && !ctx.can(SELF_USE)) throw noPermission(ASSETS_VIEW);
  return settingsOf(ctx);
});

export interface SaveEquipmentSettingsInput {
  readonly graceDays: number;
  readonly shippingInstructions?: string | null;
}

/** Saves the settings with their audit event; the command and the demo seed come here. */
export async function writeSettings(ctx: CommandContext, input: SaveEquipmentSettingsInput): Promise<EquipmentSettingsView> {
  if (!Number.isInteger(input.graceDays) || input.graceDays < 0 || input.graceDays > 365) throw refuse('invalid_input', 'grace_days_invalid', ['graceDays']);
  const [row] = await ctx.tx.select().from(assetsSettings).where(eq(assetsSettings.organizationId, ctx.organization.id)).for('update');
  ctx.expectVersion(row?.version ?? 0);
  const values = { graceDays: input.graceDays, shippingInstructions: text(input.shippingInstructions) };
  const [saved] = row
    ? await ctx.tx.update(assetsSettings).set({ ...values, version: row.version + 1 })
        .where(and(eq(assetsSettings.organizationId, ctx.organization.id), eq(assetsSettings.id, row.id))).returning()
    : await ctx.tx.insert(assetsSettings).values({ organizationId: ctx.organization.id, ...values }).returning();
  await recordAuditEvent(ctx, {
    action: 'assets.settings.saved',
    subject: { kind: assetsSettingsKind, id: saved!.id },
    changes: [{ table: assetsSettings, id: saved!.id, fields: [{ column: assetsSettings.graceDays, from: row?.graceDays ?? null, to: input.graceDays }, assetsSettings.shippingInstructions] }],
  });
  return { graceDays: saved!.graceDays, shippingInstructions: saved!.shippingInstructions, version: saved!.version };
}

export const saveEquipmentSettings = defineCommand('assets.saveEquipmentSettings', async (ctx, input: SaveEquipmentSettingsInput): Promise<EquipmentSettingsView> => {
  if (!ctx.can(ASSETS_CONFIGURE)) throw noPermission(ASSETS_CONFIGURE);
  return writeSettings(ctx, input);
});
