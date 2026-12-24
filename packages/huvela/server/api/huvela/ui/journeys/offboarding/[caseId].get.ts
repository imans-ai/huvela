import { offboardingCase, offboardingInputs } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/journeys/offboarding/[caseId] — one Offboarding Case for HR. */
export default defineHuvelaRoute({
  permission: 'huvela.offboarding.view',
  input: offboardingInputs.byCase,
  operation: offboardingCase,
});
