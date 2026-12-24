import { absencesInputs, cancelAbsence } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/absences/[absenceId]/cancel — cancels an absence, with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: absencesInputs.cancelInput,
  operation: cancelAbsence,
});
