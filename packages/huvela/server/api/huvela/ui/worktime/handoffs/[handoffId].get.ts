import { handoffById, handoffInputs } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/worktime/handoffs/[handoffId] — one revision with its Time Quantities. */
export default defineHuvelaRoute({
  permission: 'huvela.time.export',
  input: handoffInputs.handoffRef,
  operation: handoffById,
});
