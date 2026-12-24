import { defineHuvelaRoute } from '../../../../../../../kernel/http';
import { developmentInputs, acceptPlan } from '../../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/development/plans/[planId]/accept — the Person accepts their manager's draft (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: developmentInputs.planRef,
  operation: acceptPlan,
});
