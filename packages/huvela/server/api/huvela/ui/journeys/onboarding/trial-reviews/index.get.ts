import { onboardingInputs, trialReviews } from '../../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/journeys/onboarding/trial-reviews — HR's worklist of Trial Reviews. */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.view',
  input: onboardingInputs.trialReviewsQuery,
  operation: trialReviews,
});
