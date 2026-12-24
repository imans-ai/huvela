import { holdCheckIn, onboardingInputs } from '../../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/**
 * POST /api/huvela/ui/journeys/onboarding/check-ins/hold — the manager (or HR) holds a Check-in with
 * notes and attention points; the newcomer writes their own notes.
 */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: onboardingInputs.holdCheckInInput,
  operation: holdCheckIn,
});
