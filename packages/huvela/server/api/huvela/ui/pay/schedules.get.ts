import { payBaseInputs, paySchedules } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/pay/schedules — the Pay Schedules of the Organization or of one Legal Entity. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.view',
  input: payBaseInputs.scheduleList,
  operation: paySchedules,
});
