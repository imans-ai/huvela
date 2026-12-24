import { defineHuvelaRoute } from '../../../../../kernel/http';
import { saveSchedule, arrangementsInputs } from '../../../../../areas/worktime';

/** PATCH /api/huvela/ui/worktime/schedules/[id] — saves a new version of a Work Schedule (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time.configure',
  input: arrangementsInputs.scheduleChange,
  operation: saveSchedule,
});
