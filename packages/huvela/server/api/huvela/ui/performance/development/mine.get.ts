import { defineHuvelaRoute } from '../../../../../kernel/http';
import { developmentInputs, myPlan } from '../../../../../areas/performance';

/** GET /api/huvela/ui/performance/development/mine — the viewer's own Development Plans. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: developmentInputs.nothing,
  operation: myPlan,
});
