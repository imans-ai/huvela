import { payRecurringInputs, recurringList } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/pay/recurring — the Recurring Pay Elements of every relationship the viewer reaches. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.view',
  input: payRecurringInputs.listQuery,
  operation: recurringList,
});
