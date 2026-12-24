import { z } from 'zod';
import { castPollVote } from '../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: 'huvela.intranet.post', operation: castPollVote,
  input: z.object({ publicationId: Id.schema, version: z.number().int().positive(), choices: z.array(z.number().int().min(0).max(9)).max(10) }),
});
