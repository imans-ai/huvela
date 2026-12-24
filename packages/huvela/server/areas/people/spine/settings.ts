/**
 * The Organization's settings of the Population Spine (ADR 0162), stored in the `people` area's
 * settings store under one key, `spine.statistics`, and changed only through `saveSpineSettings`,
 * which also raises the spine's data version so that no cached evaluation outlives the change:
 *
 * - `workforceStatistics`: whether the workforce-statistics activity runs. Switched off, the rows
 *   of retained-restricted records stop counting and coverage says "history truncated 180 days
 *   after exit". On until the Organization decides otherwise (ADR 0162 leaves the choice to it).
 * - `graceDays`: how many days after a month end people's facts of that month are final (default
 *   five).
 *
 * The key is not one of the People settings page's: the `insights` settings screen changes it
 * through this command.
 */
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { bumpDataVersion } from '../../../kernel/analytics';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { definePeopleSetting } from '../identity/persons/ports';
import { peopleSetting } from '../identity/persons/schema';
import { settingValue, storeSetting } from '../identity/persons/settings';
import { SPINE_CODE } from './keys';

export interface SpineSettings {
  readonly workforceStatistics: boolean;
  readonly graceDays: number;
}

export const DEFAULT_SPINE_SETTINGS: SpineSettings = { workforceStatistics: true, graceDays: 5 };

export const spineSettingsSetting = definePeopleSetting<SpineSettings>({
  id: 'spine.statistics',
  labelKey: 'huvela.people.spine.settings.statistics',
  schema: z.object({ workforceStatistics: z.boolean(), graceDays: z.number().int().min(0).max(27) }).strict(),
  defaultValue: DEFAULT_SPINE_SETTINGS,
});

export interface SpineSettingsView extends SpineSettings {
  /** 0 while the Organization keeps the defaults. */
  readonly version: number;
}

async function storedVersion(ctx: OperationContext): Promise<number> {
  const [row] = await ctx.tx.select({ version: peopleSetting.version }).from(peopleSetting)
    .where(and(eq(peopleSetting.organizationId, ctx.organization.id), eq(peopleSetting.key, spineSettingsSetting.id)))
    .limit(1);
  return row?.version ?? 0;
}

/** The spine's settings for this Organization. */
export async function currentSpineSettings(ctx: OperationContext): Promise<SpineSettings> {
  return settingValue(ctx, spineSettingsSetting);
}

/** The spine's settings with their version, for the screen that changes them. */
export const spineSettings = defineQuery('people.spineSettings', async (ctx, _input: Record<string, never>): Promise<SpineSettingsView> => ({
  ...await currentSpineSettings(ctx),
  version: await storedVersion(ctx),
}));

/**
 * Changes the spine's settings for `huvela.people.configure`, or only `graceDays` for
 * `huvela.insights.configure`. Send the version read (`0` while the defaults hold). The change is
 * audited and every cached evaluation over the spine is dropped.
 */
export const saveSpineSettings = defineCommand('people.saveSpineSettings', async (ctx, input: Partial<SpineSettings>): Promise<SpineSettingsView> => {
  // Insights may change only the publication grace period, not the processing activity.
  if (!ctx.can('huvela.people.configure') && !(ctx.can('huvela.insights.configure') && Object.keys(input).every(key => key === 'graceDays'))) {
    throw new HuvelaError('no_permission', { params: { permission: 'huvela.people.configure' } });
  }
  ctx.expectVersion(await storedVersion(ctx));
  const next = spineSettingsSetting.schema.safeParse({ ...await currentSpineSettings(ctx), ...input });
  if (!next.success) {
    throw new HuvelaError('invalid_input', {
      i18nKey: 'huvela.people.spine.errors.settings',
      message: 'people: spine settings out of range',
      details: { rule: 'settings', issues: next.error.issues.map(issue => ({ path: issue.path.map(String), code: 'settings', message: 'huvela.people.spine.errors.settings' })) },
    });
  }
  const version = await storeSetting(ctx, spineSettingsSetting, next.data);
  await bumpDataVersion(ctx, { sources: [SPINE_CODE] });
  return { ...next.data, version };
});
