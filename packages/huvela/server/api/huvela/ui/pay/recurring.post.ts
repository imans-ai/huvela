import { payRecurringInputs, startRecurring } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/pay/recurring — starts an operational Recurring Pay Element. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payRecurringInputs.startInput,
  operation: startRecurring,
  status: 201,
});
