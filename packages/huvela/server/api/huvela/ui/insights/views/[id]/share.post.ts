import { z } from 'zod';
import { SHARE, shareView } from '../../../../../../areas/insights';
import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { Id } from '../../../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: SHARE,
  input: z.object({ id: Id.schema, targets: z.array(z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('person'), target: Id.schema }).strict(),
    z.object({ kind: z.literal('profile'), target: z.string().regex(/^[\w.-]{1,150}$/) }).strict(),
  ])).max(50) }).strict(),
  operation: shareView,
});
