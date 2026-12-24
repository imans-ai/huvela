import { collectiveInputs, submitCollectiveAbsence } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/collective/[id]/submit — sends it for approval after the pack's review (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.program',
  input: collectiveInputs.collectiveRef,
  operation: submitCollectiveAbsence,
});
