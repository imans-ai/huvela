import { payAccountsInputs, requestAccountChange } from '../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/pay/me/account — the worker asks for their pay to go to a new account. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.request_account',
  input: payAccountsInputs.requestInput,
  operation: requestAccountChange,
  status: 201,
});
