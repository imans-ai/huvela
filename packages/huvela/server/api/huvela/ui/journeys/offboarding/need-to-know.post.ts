import { addToNeedToKnow, offboardingInputs } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/offboarding/need-to-know — a member adds someone to an undisclosed case's list (If-Match: the case's version). */
export default defineHuvelaRoute({
  permission: 'huvela.offboarding.view',
  input: offboardingInputs.needToKnowInput,
  operation: addToNeedToKnow,
});
