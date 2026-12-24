import { payAuthorisationsInputs, recordOpposition } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/pay/oppositions — records an Opposition Record received by HR (no approval). */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payAuthorisationsInputs.oppositionInput,
  operation: recordOpposition,
  status: 201,
});
