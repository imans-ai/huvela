import { z } from 'zod';
import { confirmReview } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: 'huvela.safety.exposure_manage',
  input: z.object({ reviewId: Id.schema, decisions: z.array(z.object({ action: z.enum(['confirm', 'replace', 'end', 'no_change']), groupId: Id.schema, groupVersionId: Id.schema.optional(), activities: z.string().trim().max(4000).optional() })).max(100) }),
  operation: confirmReview,
});
