import { obligationsInputs, recordResponse } from '../../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/obligations/[obligationId]/responses — records a return or an Authority Response with its evidence (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.obligations.manage',
  input: obligationsInputs.responseInput,
  operation: recordResponse,
  status: 201,
});
