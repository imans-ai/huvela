import { confirmProgramming, programmingInputs } from '../../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/vacation/programmings/[programmingId]/confirm — confirms a programming waiting on HR's list (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.program',
  input: programmingInputs.confirmInput,
  operation: confirmProgramming,
});
