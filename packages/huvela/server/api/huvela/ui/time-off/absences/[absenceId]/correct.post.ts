import { absencesInputs, correctAbsence } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/absences/[absenceId]/correct — corrects an absence recorded wrongly, with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: absencesInputs.correctInput,
  operation: correctAbsence,
});
