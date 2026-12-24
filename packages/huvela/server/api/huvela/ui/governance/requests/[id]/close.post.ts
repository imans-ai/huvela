import { governanceInputs, closeRequest } from '../../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/governance/requests/[id]/close — closes a request with its outcome and answer (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.requests.manage',
  input: governanceInputs.closeInput,
  operation: closeRequest,
});
