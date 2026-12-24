import { deskInputs, worklist } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/services/worklist — the Desk Agent's worklist: a view, the search, the filters and a page. */
export default defineHuvelaRoute({
  permission: 'huvela.services.handle',
  input: deskInputs.worklistQuery,
  operation: worklist,
});
