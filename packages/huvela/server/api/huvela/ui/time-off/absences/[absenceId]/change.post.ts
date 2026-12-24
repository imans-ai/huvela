import { absencesInputs, changeAbsence } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/absences/[absenceId]/change — extends, shortens or ends an absence, or records the return (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: absencesInputs.changeInput,
  operation: changeAbsence,
});
