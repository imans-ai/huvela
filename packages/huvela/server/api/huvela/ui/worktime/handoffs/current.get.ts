import { handoff, handoffInputs } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/worktime/handoffs/current — a period's hand-off (latest revision unless one is named) with its Time Quantities. */
export default defineHuvelaRoute({
  permission: 'huvela.time.export',
  input: handoffInputs.handoffInput,
  operation: handoff,
});
