import { attest, offboardingInputs } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/offboarding/attest — HR attests what an unknown source could not say (If-Match: the assessment's version). */
export default defineHuvelaRoute({
  permission: 'huvela.offboarding.manage',
  input: offboardingInputs.attestInput,
  operation: attest,
});
