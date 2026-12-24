import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { cyclesInputs, cycleReviews } from '../../../../../../areas/performance';

/** GET /api/huvela/ui/performance/cycles/[cycleId]/reviews — the reviews of a cycle a Grant covers. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.view',
  input: cyclesInputs.cycleRef,
  operation: cycleReviews,
});
