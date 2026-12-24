import { requestsInputs, resume } from '../../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/services/desk/requests/[id]/resume — takes the request off hold (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.services.handle',
  input: requestsInputs.resumeInput,
  operation: resume,
});
