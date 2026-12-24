import { changeRecurring, payRecurringInputs } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/pay/recurring/[recurringId]/change — changes an operational line's terms from a day (If-Match: its version). */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payRecurringInputs.changeInput,
  operation: changeRecurring,
});
