import { collectiveAbsence, collectiveInputs } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/collective/[id] — one Collective Absence: the preview of its members until applied, their outcomes after. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: collectiveInputs.collectiveRef,
  operation: collectiveAbsence,
});
