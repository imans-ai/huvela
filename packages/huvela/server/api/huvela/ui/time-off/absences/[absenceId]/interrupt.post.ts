import { absencesInputs, interruptAbsence } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/absences/[absenceId]/interrupt — interrupts an absence from a date, with the cause (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: absencesInputs.interruptInput,
  operation: interruptAbsence,
});
