import { defineHuvelaRoute } from '../../../../kernel/http';
import { saveSchedule, arrangementsInputs } from '../../../../areas/worktime';

/** POST /api/huvela/ui/worktime/schedules — creates a Work Schedule with its first version. */
export default defineHuvelaRoute({
  permission: 'huvela.time.configure',
  input: arrangementsInputs.scheduleInput,
  operation: saveSchedule,
  status: 201,
});
