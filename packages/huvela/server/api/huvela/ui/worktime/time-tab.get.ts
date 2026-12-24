import { defineHuvelaRoute } from '../../../../kernel/http';
import { timeTab, arrangementsInputs } from '../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/time-tab — the Person Record's Time tab (read under `huvela.time.view`, access decided per relationship). */
export default defineHuvelaRoute({
  permission: 'huvela.time.view',
  input: arrangementsInputs.timeTabQuery,
  operation: timeTab,
});
