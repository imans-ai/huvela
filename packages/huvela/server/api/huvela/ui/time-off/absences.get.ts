import { absences, absencesInputs } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/time-off/absences — every absence the viewer may see, filtered. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: absencesInputs.listQuery,
  operation: absences,
});
