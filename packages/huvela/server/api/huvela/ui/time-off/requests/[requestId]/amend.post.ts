import { amendRequest, changesInputs } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/requests/[requestId]/amend — asks for other periods for an approved request that has not started (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: changesInputs.amendInput,
  operation: amendRequest,
});
