import { cancelCollectiveAbsence, collectiveInputs } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/collective/[id]/cancel — cancels it before it starts, with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.program',
  input: collectiveInputs.cancelInput,
  operation: cancelCollectiveAbsence,
});
