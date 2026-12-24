import { appeal, moderationInputs } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/moderation/[caseId]/appeal — the author appeals a removal, once (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.view',
  input: moderationInputs.appealInput,
  operation: appeal,
});
