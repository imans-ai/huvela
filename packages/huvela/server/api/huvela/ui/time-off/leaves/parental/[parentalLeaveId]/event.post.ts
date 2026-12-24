import { leavesInputs, recordParentalEvent } from '../../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/leaves/parental/[parentalLeaveId]/event — records the birth or the discharge on a recorded leave (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: leavesInputs.parentalEventInput,
  operation: recordParentalEvent,
});
