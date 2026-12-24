import { restoreAfterTermination, terminationInputs } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/terminations/[effectId]/restore — restores an absence a cancelled termination had cancelled or shortened (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: terminationInputs.restoreInput,
  operation: restoreAfterTermination,
});
