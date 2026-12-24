import { obligationsInputs, recordAttempt } from '../../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/obligations/[obligationId]/attempts — records a delivery with its evidence (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.obligations.manage',
  input: obligationsInputs.attemptInput,
  operation: recordAttempt,
  status: 201,
});
