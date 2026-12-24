import { defineHuvelaRoute } from '../../../../../../../kernel/http';
import { developmentInputs, cancelPlan } from '../../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/development/plans/[planId]/cancel — cancels a draft or the active plan (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: developmentInputs.planRef,
  operation: cancelPlan,
});
