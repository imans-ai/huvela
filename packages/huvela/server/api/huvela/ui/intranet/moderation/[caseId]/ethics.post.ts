import { handOverToEthics, moderationInputs } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/moderation/[caseId]/ethics — hands the case to the ethics channel through governance's intake (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.moderate',
  input: moderationInputs.caseInput,
  operation: handOverToEthics,
});
