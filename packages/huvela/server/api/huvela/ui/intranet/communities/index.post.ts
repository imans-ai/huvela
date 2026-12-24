import { z } from 'zod';
import { createSpace } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.intranet.view',
  input: z.object({ name: z.string().max(120), description: z.string().max(1000).optional(), mode: z.enum(['open', 'closed']), audience: z.unknown().optional() }),
  operation: createSpace,
});
