import { payAuthorisationsInputs, withdrawOpposition } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/pay/oppositions/[oppositionId]/withdraw — records the withdrawal of an Opposition Record. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payAuthorisationsInputs.withdrawInput,
  operation: withdrawOpposition,
});
