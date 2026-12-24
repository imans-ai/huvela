import { decide, moderationInputs } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/moderation/[caseId]/decide — the first decision, or the decision on an appeal (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.moderate',
  input: moderationInputs.decideInput,
  operation: decide,
});
