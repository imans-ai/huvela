import { collectiveInputs, draftCollectiveAbsence } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/time-off/collective — creates a draft Collective Absence, or changes a draft or a rejected one (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.program',
  input: collectiveInputs.draftInput,
  operation: draftCollectiveAbsence,
});
