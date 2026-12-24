import { recordExitConversation, offboardingInputs } from '../../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/offboarding/exit/record — records the Exit Conversation as held or declined (If-Match: its version). */
export default defineHuvelaRoute({
  permission: 'huvela.exit_interviews.read',
  input: offboardingInputs.recordExitInput,
  operation: recordExitConversation,
});
