import { payBaseInputs, payPeriods } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/pay/schedules/[payScheduleId]/periods — the Pay Periods of a schedule over an interval. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.view',
  input: payBaseInputs.periodsQuery,
  operation: payPeriods,
});
