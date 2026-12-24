import { defineHuvelaRoute } from '../../../../../kernel/http';
import { cyclesInputs, cycle } from '../../../../../areas/performance';

/** GET /api/huvela/ui/performance/cycles/[cycleId] — one cycle with its counts. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.view',
  input: cyclesInputs.cycleRef,
  operation: cycle,
});
