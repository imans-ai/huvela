import { saveHandover, offboardingInputs } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/offboarding/handover — the leaver, the line manager or HR saves the Work Hand-over (If-Match: the case's version). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: offboardingInputs.handoverInput,
  operation: saveHandover,
});
