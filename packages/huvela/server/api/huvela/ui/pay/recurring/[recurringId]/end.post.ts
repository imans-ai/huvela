import { endRecurring, payRecurringInputs } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/pay/recurring/[recurringId]/end — ends an operational line from a day (If-Match: its version). */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payRecurringInputs.endInput,
  operation: endRecurring,
});
