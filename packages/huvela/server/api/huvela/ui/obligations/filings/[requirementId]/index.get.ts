import { filing, obligationsInputs } from '../../../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/obligations/filings/[requirementId] — one Filing Requirement with its revisions. */
export default defineHuvelaRoute({
  permission: 'huvela.obligations.view',
  input: obligationsInputs.requirementRef,
  operation: filing,
});
