import { z } from 'zod';
import { acknowledgeAlert, snoozeAlert } from '../../../../../../areas/insights';
import { defineHuvelaRoute, defineCommand } from '../../../../../../kernel/http';
import { Id } from '../../../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: 'huvela.insights.view', input: z.object({ id: Id.schema, action: z.enum(['acknowledge', 'snooze']) }).strict(),
  operation: defineCommand('insights.handleAlert', (ctx, input: { id: Id; action: 'acknowledge' | 'snooze' }) =>
    input.action === 'acknowledge' ? acknowledgeAlert(ctx, input.id) : snoozeAlert(ctx, input.id)),
});
