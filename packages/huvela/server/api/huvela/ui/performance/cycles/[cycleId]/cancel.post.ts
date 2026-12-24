import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { cyclesInputs, cancelCycle } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/cycles/[cycleId]/cancel — cancels a draft cycle (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.manage',
  input: cyclesInputs.cancelInput,
  operation: cancelCycle,
});
