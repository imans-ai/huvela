import { catalogue, definition } from '../../../kernel/analytics';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import { INSIGHTS_PERMISSION } from '../boards';

function checkPermission(ctx: OperationContext): void {
  if (!ctx.can(INSIGHTS_PERMISSION)) throw new HuvelaError('no_permission', { params: { permission: INSIGHTS_PERMISSION } });
}

export const metricCatalogue = defineQuery('insights.metricCatalogue', async (ctx, input: Record<string, never>) => {
  checkPermission(ctx);
  return catalogue(ctx, input);
});

export const metricDefinition = defineQuery('insights.metricDefinition', async (ctx, input: { metric: string }) => {
  checkPermission(ctx);
  return definition(ctx, input);
});
