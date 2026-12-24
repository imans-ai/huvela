import { defineHuvelaRoute } from '../../../../kernel/http';
import { listDrafts, compensationStructuresInputs } from '../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/drafts — open drafts, of one structure or all. */
export default defineHuvelaRoute({
  permission: 'huvela.compensation.view',
  input: compensationStructuresInputs.draftsQuery,
  operation: listDrafts,
});
