import { decideRejection, obligationsInputs } from '../../../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/obligations/responses/[responseId]/decision — decides about a rejection. */
export default defineHuvelaRoute({
  permission: 'huvela.obligations.manage',
  input: obligationsInputs.rejectionInput,
  operation: decideRejection,
  status: 201,
});
