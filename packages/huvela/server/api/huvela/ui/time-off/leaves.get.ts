import { leaveCases, leavesInputs } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/time-off/leaves — the leave cases of the viewer's population: sickness, accident and parental absences with their Benefit and Return Cases and what is due. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: leavesInputs.casesQuery,
  operation: leaveCases,
});
