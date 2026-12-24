import { planOffboarding, offboardingInputs } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/offboarding/plan — a Notice Record revision and the termination draft (If-Match: the case's version). */
export default defineHuvelaRoute({
  permission: 'huvela.offboarding.manage',
  input: offboardingInputs.planInput,
  operation: planOffboarding,
});
