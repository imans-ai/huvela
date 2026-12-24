import { reply, requestsInputs } from '../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/services/my-requests/[id]/replies — the requester writes to the Desk (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: requestsInputs.myReplyInput,
  operation: reply,
});
