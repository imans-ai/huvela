import { z } from 'zod';
import { submitIntake } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: z.object({ channel: z.literal('referral'), postingVersionId: Id.schema.nullish(), name: z.string().max(200), email: z.string().max(254).nullish(), phone: z.string().max(40).nullish(), note: z.string().max(2000).nullish(), agreed: z.boolean() }),
  operation: submitIntake,
});
