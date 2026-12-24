import { absence, absencesInputs } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/absences/[absenceId] — one absence with its segments, history and the closed periods it lies in. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: absencesInputs.absenceRef,
  operation: absence,
});
