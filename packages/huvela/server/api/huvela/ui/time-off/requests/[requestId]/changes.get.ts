import { changesInputs, requestChanges } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/requests/[requestId]/changes — the amendments and cancellation requests of a request, and whether one may be asked. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: changesInputs.changesQuery,
  operation: requestChanges,
});
