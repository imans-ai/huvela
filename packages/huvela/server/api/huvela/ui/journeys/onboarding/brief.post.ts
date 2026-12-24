import { onboardingInputs, saveBrief } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/onboarding/brief — saves the First-day Brief (the manager or HR). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: onboardingInputs.saveBriefInput,
  operation: saveBrief,
});
