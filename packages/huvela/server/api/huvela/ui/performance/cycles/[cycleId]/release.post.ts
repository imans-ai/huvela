import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { reviewsInputs, releaseCycle } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/cycles/[cycleId]/release — releases every ready review a Grant covers. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.manage',
  input: reviewsInputs.cycleRef,
  operation: releaseCycle,
});
