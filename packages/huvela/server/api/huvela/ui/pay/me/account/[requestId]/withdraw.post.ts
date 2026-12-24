import { payAccountsInputs, withdrawAccountChange } from '../../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/pay/me/account/[requestId]/withdraw — the worker withdraws a waiting request (If-Match: its version). */
export default defineHuvelaRoute({
  permission: 'huvela.pay.request_account',
  input: payAccountsInputs.requestRef,
  operation: withdrawAccountChange,
});
