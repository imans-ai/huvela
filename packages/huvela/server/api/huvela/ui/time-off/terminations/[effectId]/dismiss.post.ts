import { dismissTerminationEffect, terminationInputs } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/terminations/[effectId]/dismiss — leaves an effect as it is, with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: terminationInputs.dismissInput,
  operation: dismissTerminationEffect,
});
