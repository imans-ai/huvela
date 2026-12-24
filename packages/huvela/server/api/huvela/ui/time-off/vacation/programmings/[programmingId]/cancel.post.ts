import { cancelProgramming, programmingInputs } from '../../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/vacation/programmings/[programmingId]/cancel — cancels a programming before it starts (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.program',
  input: programmingInputs.cancelInput,
  operation: cancelProgramming,
});
