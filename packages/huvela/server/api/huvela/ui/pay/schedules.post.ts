import { payBaseInputs, savePaySchedule } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/pay/schedules — creates a Pay Schedule for a Legal Entity. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.configure',
  input: payBaseInputs.scheduleInput,
  operation: savePaySchedule,
  status: 201,
});
