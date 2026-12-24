import { defineHuvelaRoute } from '../../../../../kernel/http';
import { meetingsInputs, mySeries } from '../../../../../areas/performance';

/** GET /api/huvela/ui/performance/one-on-ones — the viewer's 1:1 Series. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: meetingsInputs.nothing,
  operation: mySeries,
});
