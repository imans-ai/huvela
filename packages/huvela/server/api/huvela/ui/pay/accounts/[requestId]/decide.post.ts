import { decideAccountChange, payAccountsInputs } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/pay/accounts/[requestId]/decide — approves with a verification note or refuses (If-Match: the request's version). */
export default defineHuvelaRoute({
  permission: 'huvela.pay.decide_account',
  input: payAccountsInputs.decideInput,
  operation: decideAccountChange,
});
