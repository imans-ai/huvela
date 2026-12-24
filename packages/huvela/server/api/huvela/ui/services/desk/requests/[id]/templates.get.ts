import { deskInputs, replyTemplatesFor } from '../../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** GET /api/huvela/ui/services/desk/requests/[id]/templates — the Desk's Reply Templates, filled for this request. */
export default defineHuvelaRoute({
  permission: 'huvela.services.handle',
  input: deskInputs.requestPartQuery,
  operation: replyTemplatesFor,
});
