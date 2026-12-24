import { chooseBuddy, onboardingInputs } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/onboarding/buddy — the manager or HR chooses the Buddy. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: onboardingInputs.chooseBuddyInput,
  operation: chooseBuddy,
});
