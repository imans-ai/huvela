import { leavesInputs, recordParentalLeave } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/leaves/parental — records a parental leave from its facts; the pack sets the end and the stretches. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: leavesInputs.parentalInput,
  operation: recordParentalLeave,
});
