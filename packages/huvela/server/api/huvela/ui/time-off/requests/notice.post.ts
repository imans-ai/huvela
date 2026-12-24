import { giveNotice, requestsInputs } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/requests/notice — a notice of a protected absence (no approval; HR confirms). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: requestsInputs.requestInput,
  operation: giveNotice,
});
