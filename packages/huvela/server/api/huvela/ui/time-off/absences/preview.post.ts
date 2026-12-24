import { absencesInputs, previewAbsenceChange } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/absences/preview — what a record, change, interruption, correction or cancellation would do, and its token. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: absencesInputs.previewInput,
  operation: previewAbsenceChange,
});
