import { z } from 'zod';
import { saveSpineSettings, spineSettings } from '../../people';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';

export const INSIGHTS_CONFIGURE = 'huvela.insights.configure';
export const settingsInput = z.object({ graceDays: z.number().int().min(0).max(27) }).strict();

function requireSettings(ctx: OperationContext): void {
  if (!ctx.can(INSIGHTS_CONFIGURE)) throw new HuvelaError('no_permission', { params: { permission: INSIGHTS_CONFIGURE } });
}

export const settings = defineQuery('insights.settings', async (ctx, _input: Record<string, never>) => {
  requireSettings(ctx);
  const { graceDays, version } = await spineSettings(ctx, {});
  return { graceDays, version };
});

export const saveSettings = defineCommand('insights.saveSettings', async (ctx, input: z.infer<typeof settingsInput>) => {
  requireSettings(ctx);
  const { version: current } = await spineSettings(ctx, {});
  ctx.expectVersion(current);
  const { graceDays, version } = await saveSpineSettings(ctx, { graceDays: input.graceDays }, { expectedVersion: current });
  return { graceDays, version };
});
