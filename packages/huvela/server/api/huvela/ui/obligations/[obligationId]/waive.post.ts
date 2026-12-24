import { obligationsInputs, waive } from '../../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/obligations/[obligationId]/waive — waives an Organization-defined obligation, with the reason (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.obligations.manage',
  input: obligationsInputs.reasonInput,
  operation: waive,
});
