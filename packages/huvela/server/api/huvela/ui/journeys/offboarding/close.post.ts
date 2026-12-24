import { closeOffboarding, offboardingInputs } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/offboarding/close — closes a communicated case whose Statutory Items are done (If-Match: the case's version). */
export default defineHuvelaRoute({
  permission: 'huvela.offboarding.manage',
  input: offboardingInputs.byCase,
  operation: closeOffboarding,
});
