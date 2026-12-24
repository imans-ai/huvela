import { offboardingCases, offboardingInputs } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/journeys/offboarding — the Offboarding Cases the viewer may see, the soonest last day first. */
export default defineHuvelaRoute({
  permission: 'huvela.offboarding.view',
  input: offboardingInputs.casesQuery,
  operation: offboardingCases,
});
