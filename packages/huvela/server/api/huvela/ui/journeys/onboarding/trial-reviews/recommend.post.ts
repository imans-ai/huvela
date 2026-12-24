import { onboardingInputs, recommendTrialOutcome } from '../../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/onboarding/trial-reviews/recommend — the manager (or HR) recommends a trial outcome. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: onboardingInputs.recommendInput,
  operation: recommendTrialOutcome,
});
