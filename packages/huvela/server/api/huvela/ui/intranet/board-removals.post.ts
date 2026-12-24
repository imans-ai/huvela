import { z } from 'zod';
import { decideBoardRemoval } from '../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

const target = z.object({ publicationId: Id.schema });
export default defineHuvelaRoute({
  permission: 'huvela.intranet.view', operation: decideBoardRemoval,
  input: z.union([
    target.extend({ action: z.literal('propose'), reason: z.string().max(80), conceal: z.boolean().optional() }),
    target.extend({ action: z.enum(['approve', 'appeal', 'restore', 'uphold']) }),
  ]),
});
