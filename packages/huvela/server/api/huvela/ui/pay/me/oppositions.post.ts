import { payAuthorisationsInputs, recordOpposition } from '../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/pay/me/oppositions — the worker records their own opposition, in one step. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.view_own',
  input: payAuthorisationsInputs.oppositionInput,
  operation: recordOpposition,
  status: 201,
});
