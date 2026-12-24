import { absencesInputs, recordAbsence } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/time-off/absences — records an absence (HR); a retroactive one carries the preview token. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: absencesInputs.recordInput,
  operation: recordAbsence,
});
