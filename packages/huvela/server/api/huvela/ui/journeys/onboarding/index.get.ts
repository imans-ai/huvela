import { onboarding, onboardingInputs } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/**
 * GET /api/huvela/ui/journeys/onboarding?journeyId= — the onboarding records of one Journey as the
 * viewer may see them (the newcomer, the manager, the buddy or HR; the entry point decides).
 */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: onboardingInputs.byJourney,
  operation: onboarding,
});
