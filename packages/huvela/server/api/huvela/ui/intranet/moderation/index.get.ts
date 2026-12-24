import { moderationInputs, moderationQueue } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/intranet/moderation — the moderation queue and the Publishing Restrictions; no reporter is named. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.moderate',
  input: moderationInputs.queueQuery,
  operation: moderationQueue,
});
