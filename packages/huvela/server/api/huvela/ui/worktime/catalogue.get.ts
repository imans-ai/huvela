import { defineHuvelaRoute } from '../../../../kernel/http';
import { workingTimeCatalogue, arrangementsInputs } from '../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/catalogue — Work Schedules, Shift Templates and Crews (the schedules page). */
export default defineHuvelaRoute({
  permission: 'huvela.time.configure',
  input: arrangementsInputs.empty,
  operation: workingTimeCatalogue,
});
