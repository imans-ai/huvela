import { obligationsInputs, worklist } from '../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/obligations — the obligations worklist with its filters. */
export default defineHuvelaRoute({
  permission: 'huvela.obligations.view',
  input: obligationsInputs.worklistQuery,
  operation: worklist,
});
