import { applyCollectiveAbsence, collectiveInputs } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/collective/[id]/apply — writes an approved Collective Absence for each member (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.program',
  input: collectiveInputs.collectiveRef,
  operation: applyCollectiveAbsence,
});
