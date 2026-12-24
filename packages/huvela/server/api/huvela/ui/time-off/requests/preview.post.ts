import { previewRequest, requestsInputs } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/requests/preview — the request form's live check: quantity, balance after it, who else is away. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: requestsInputs.previewInput,
  operation: previewRequest,
});
