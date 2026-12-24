import { accountRequests, payAccountsInputs } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/**
 * GET /api/huvela/ui/pay/accounts — payment account requests to decide, and the latest decided, masked.
 * Reading them is viewing pay facts (`huvela.pay.view`); deciding one takes `huvela.pay.decide_account`.
 */
export default defineHuvelaRoute({
  permission: 'huvela.pay.view',
  input: payAccountsInputs.listQuery,
  operation: accountRequests,
});
