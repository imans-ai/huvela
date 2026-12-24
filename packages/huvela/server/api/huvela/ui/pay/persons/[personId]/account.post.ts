import { payAccountsInputs, requestAccountChange } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/pay/persons/[personId]/account — HR asks, on the worker's behalf, for a new payment account. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payAccountsInputs.requestInput,
  operation: requestAccountChange,
  status: 201,
});
