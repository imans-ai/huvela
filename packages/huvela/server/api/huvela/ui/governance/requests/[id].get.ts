import { governanceInputs, getRequest } from '../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/governance/requests/[id] — one data-subject request. */
export default defineHuvelaRoute({
  permission: 'huvela.governance.view',
  input: governanceInputs.byId,
  operation: getRequest,
});
