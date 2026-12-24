import { resubmitChangeRequest, personalDataInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/change-requests/[requestId]/resubmit — the requester submits a returned request again (send `If-Match` with its version). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: personalDataInputs.resubmitInput,
  operation: resubmitChangeRequest,
});
