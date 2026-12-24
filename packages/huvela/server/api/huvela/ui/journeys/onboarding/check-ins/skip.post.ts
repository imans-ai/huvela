import { onboardingInputs, skipCheckIn } from '../../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/onboarding/check-ins/skip — the manager or HR records why a Check-in did not happen. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: onboardingInputs.skipCheckInInput,
  operation: skipCheckIn,
});
