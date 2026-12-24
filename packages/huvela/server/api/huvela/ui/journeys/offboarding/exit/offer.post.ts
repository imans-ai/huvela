import { offerExitConversation, offboardingInputs } from '../../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/offboarding/exit/offer — offers the identified Exit Conversation. */
export default defineHuvelaRoute({
  permission: 'huvela.offboarding.manage',
  input: offboardingInputs.offerExitInput,
  operation: offerExitConversation,
});
