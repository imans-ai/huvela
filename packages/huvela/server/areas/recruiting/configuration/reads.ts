/**
 * The configuration as the screens read it in one call: the settings, the Pipeline Templates with
 * their stages and the close reasons. The settings page edits it; the Opening form picks a template
 * from it. Nothing here is about a person, so any recruiting Permission reads it.
 */
import type { PermissionCode } from '@imans/app-kit';
import { defineQuery } from '../../../kernel/http';
import { type CloseReasonView, closeReasons } from './close-reasons';
import { groupErrors } from './errors';
import { RECRUITING_CONFIGURE, RECRUITING_MANAGE, RECRUITING_VIEW, REQUISITIONS_MANAGE, REQUISITIONS_REQUEST } from './kinds';
import { type RecruitingSettingsView, settingsOf } from './settings';
import { type PipelineTemplateView, pipelineTemplates } from './templates';

const { noPermission } = groupErrors('configuration');

const READERS: readonly PermissionCode[] = [RECRUITING_CONFIGURE, RECRUITING_MANAGE, RECRUITING_VIEW, REQUISITIONS_MANAGE, REQUISITIONS_REQUEST];

export interface RecruitingConfigurationView {
  readonly settings: RecruitingSettingsView;
  readonly templates: readonly PipelineTemplateView[];
  readonly closeReasons: readonly CloseReasonView[];
  /** Whether the viewer may change it. */
  readonly canConfigure: boolean;
}

export const recruitingConfiguration = defineQuery('recruiting.configuration', async (ctx, _input: Record<string, never>): Promise<RecruitingConfigurationView> => {
  if (!READERS.some(code => ctx.can(code))) throw noPermission(RECRUITING_CONFIGURE);
  return {
    settings: await settingsOf(ctx),
    templates: await pipelineTemplates(ctx),
    closeReasons: await closeReasons(ctx),
    canConfigure: ctx.can(RECRUITING_CONFIGURE),
  };
});
