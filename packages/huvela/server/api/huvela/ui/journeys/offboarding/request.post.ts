import { requestOffboarding, offboardingInputs } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/offboarding/request — the worker resigns, or the line manager asks to end a report's relationship. */
export default defineHuvelaRoute({
  permission: 'huvela.offboarding.request',
  input: offboardingInputs.requestInput,
  operation: requestOffboarding,
});
