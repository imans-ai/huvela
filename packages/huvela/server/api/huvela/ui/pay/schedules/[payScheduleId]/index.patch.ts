import { payBaseInputs, savePaySchedule } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** PATCH /api/huvela/ui/pay/schedules/[payScheduleId] — changes a Pay Schedule (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay.configure',
  input: payBaseInputs.scheduleChange,
  operation: savePaySchedule,
});
