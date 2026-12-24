import { handoffInputs, handoffs } from '../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/worktime/handoffs — hand-off revisions, newest first, with their acceptance. */
export default defineHuvelaRoute({
  permission: 'huvela.time.export',
  input: handoffInputs.listInput,
  operation: handoffs,
});
