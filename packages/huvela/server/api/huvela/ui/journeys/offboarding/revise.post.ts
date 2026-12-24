import { reviseOffboardingPlan, offboardingInputs } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/offboarding/revise — a new plan; a new Modality or regime restarts the route (If-Match: the case's version). */
export default defineHuvelaRoute({
  permission: 'huvela.offboarding.manage',
  input: offboardingInputs.reviseInput,
  operation: reviseOffboardingPlan,
});
