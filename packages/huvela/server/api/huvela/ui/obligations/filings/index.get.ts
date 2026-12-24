import { filings, obligationsInputs } from '../../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/obligations/filings — Filing Requirements with their three axes. */
export default defineHuvelaRoute({
  permission: 'huvela.obligations.view',
  input: obligationsInputs.worklistQuery,
  operation: filings,
});
