import { changesInputs, requestCancellation } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/requests/[requestId]/request-cancellation — cancels an approved request at once or asks for it to be cancelled (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: changesInputs.cancellationInput,
  operation: requestCancellation,
});
