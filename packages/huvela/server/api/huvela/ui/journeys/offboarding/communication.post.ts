import { recordCommunication, offboardingInputs } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/offboarding/communication — records the Communication, which applies the decided termination (If-Match: the case's version). */
export default defineHuvelaRoute({
  permission: 'huvela.offboarding.manage',
  input: offboardingInputs.communicationInput,
  operation: recordCommunication,
});
