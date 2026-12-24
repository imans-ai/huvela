import { collectiveAbsences, collectiveInputs } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/time-off/collective — the Organization's Collective Absences, newest first. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: collectiveInputs.listQuery,
  operation: collectiveAbsences,
});
