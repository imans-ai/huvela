import { defineQuery } from '../../kernel/http';
import { developmentOptions } from './development';
import { FEEDBACK_FRAMEWORKS, FRAMEWORK_PARTS } from './feedback';
import { performanceDefaultsOf } from './settings-store';
import { PERFORMANCE_CONFIGURE, PERFORMANCE_PARTICIPATE, requirePermission } from './templates/common';

export const performanceSettings = defineQuery('performance.settings', async (ctx, _input: Record<string, never>) => {
  requirePermission(ctx, PERFORMANCE_CONFIGURE);
  const settings = await performanceDefaultsOf(ctx);
  return { ...settings, frameworks: FEEDBACK_FRAMEWORKS.map(code => ({ code, parts: FRAMEWORK_PARTS[code] })),
    actionKinds: (await developmentOptions(ctx, {})).actionKinds };
});

export const meetingDefaults = defineQuery('performance.meetingDefaults', async (ctx, _input: Record<string, never>) => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const { defaults: { cadence, agendaTemplates } } = await performanceDefaultsOf(ctx);
  return { cadence, agendaTemplates };
});
