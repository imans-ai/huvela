import { assess, offboardingInputs } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/offboarding/assess — computes the Dismissal Assessment on the current Notice Record (If-Match: the case's version). */
export default defineHuvelaRoute({
  permission: 'huvela.offboarding.manage',
  input: offboardingInputs.byCase,
  operation: assess,
});
