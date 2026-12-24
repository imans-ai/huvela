import { z } from 'zod';
import { savePoll } from '../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { Instant } from '../../../../kernel/time';

export default defineHuvelaRoute({
  permission: 'huvela.intranet.post', operation: savePoll,
  input: z.object({ publicationId: Id.schema, question: z.string().max(240), options: z.array(z.string().max(120)).max(10), multiple: z.boolean(), closesAt: Instant.schema }),
});
