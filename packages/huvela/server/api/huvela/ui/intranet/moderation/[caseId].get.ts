import { moderationCase, moderationInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/intranet/moderation/[caseId] — one moderation case, with its reports and decisions. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.moderate',
  input: moderationInputs.caseQuery,
  operation: moderationCase,
});
