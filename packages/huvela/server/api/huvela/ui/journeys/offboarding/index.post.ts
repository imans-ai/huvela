import { openOffboarding, offboardingInputs } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/offboarding — HR opens a requested case (If-Match: its version) or one of its own. */
export default defineHuvelaRoute({
  permission: 'huvela.offboarding.manage',
  input: offboardingInputs.openInput,
  operation: openOffboarding,
});
