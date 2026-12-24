import { defineHuvelaRoute } from '../../../../../../../kernel/http';
import { developmentInputs, activatePlan } from '../../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/development/plans/[planId]/activate — the manager activates a draft for a Person without a user account (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: developmentInputs.planRef,
  operation: activatePlan,
});
