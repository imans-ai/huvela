import { governanceInputs, exportRequest } from '../../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/governance/requests/[id]/export — gathers what Huvela holds about the person (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.requests.manage',
  input: governanceInputs.byId,
  operation: exportRequest,
});
