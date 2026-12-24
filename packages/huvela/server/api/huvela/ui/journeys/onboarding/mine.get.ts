import { myOnboardings, onboardingInputs } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/journeys/onboarding/mine — the onboardings I take part in as newcomer, manager or buddy. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: onboardingInputs.nothing,
  operation: myOnboardings,
});
