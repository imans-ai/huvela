import { onboardingInputs, releaseBrief } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/onboarding/release — releases the First-day Brief to the newcomer. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: onboardingInputs.byJourney,
  operation: releaseBrief,
});
