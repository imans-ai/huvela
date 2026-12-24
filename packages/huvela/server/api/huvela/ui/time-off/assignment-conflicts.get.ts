import { assignmentConflicts, entitlementsInputs } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/time-off/assignment-conflicts — relationships two policies matched, in the viewer's reach. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: entitlementsInputs.empty,
  operation: assignmentConflicts,
});
