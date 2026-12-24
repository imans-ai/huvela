import { z } from 'zod';
import { advancePlan, answerReview, closePlan } from '../../../../areas/occupational-health';
import { defineHuvelaRoute, defineCommand } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

const version = z.number().int().positive();
const input = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('advance'), version, planId: Id.schema, state: z.enum(['agreed', 'monitoring']), compatibleWork: z.boolean().optional() }),
  z.strictObject({ action: z.literal('close'), version, planId: Id.schema, reason: z.enum(['completed', 'reassigned', 'cancelled']) }),
  z.strictObject({ action: z.literal('answer'), version, reviewId: Id.schema, answer: z.enum(['upheld', 'reconsider', 'exam_requested']) }),
]);

const operation = defineCommand('occupational-health.manageAdaptationWorklist', async (ctx, args: z.infer<typeof input>) => {
  const options = { expectedVersion: args.version };
  if (args.action === 'advance') return advancePlan(ctx, args, options);
  if (args.action === 'close') return closePlan(ctx, args, options);
  return answerReview(ctx, args, options);
});

export default defineHuvelaRoute({ permission: 'huvela.occupational_health.adaptation_manage', operation, input });
