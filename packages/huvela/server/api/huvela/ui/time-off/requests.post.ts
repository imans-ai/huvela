import { draftRequest, requestsInputs } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/time-off/requests — a new request (draft, or sent with `submit`; send an idempotency key). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: requestsInputs.draftInput,
  operation: draftRequest,
});
