import { obligationsInputs, obligation } from '../../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/obligations/[obligationId] — one obligation with its due-date explanation and attempts. */
export default defineHuvelaRoute({
  permission: 'huvela.obligations.view',
  input: obligationsInputs.obligationRef,
  operation: obligation,
});
