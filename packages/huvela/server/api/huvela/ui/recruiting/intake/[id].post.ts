import { z } from 'zod';
import { confirmIntake, discardIntake, resolveIntake } from '../../../../../areas/recruiting';
import { defineHuvelaRoute, defineCommand } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

const input = z.object({ id: Id.schema, version: z.number().int().positive(), action: z.enum(['confirm', 'discard', 'resolve']), personId: Id.schema.nullish(), openingId: Id.schema.nullish(), duplicatesReviewed: z.boolean().optional() });

export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input,
  operation: defineCommand('recruiting.intakeAction', async (ctx, action: z.infer<typeof input>) => {
    const options = { expectedVersion: action.version };
    if (action.action === 'confirm') return confirmIntake(ctx, action, options);
    if (action.action === 'discard') return discardIntake(ctx, action, options);
    return resolveIntake(ctx, action, options);
  }),
});
