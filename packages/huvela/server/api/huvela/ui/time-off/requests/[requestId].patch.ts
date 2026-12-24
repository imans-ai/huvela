import { updateRequest, requestsInputs } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PATCH /api/huvela/ui/time-off/requests/[requestId] — changes a draft or a returned request (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: requestsInputs.updateInput,
  operation: updateRequest,
});
