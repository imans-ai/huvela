import { payEmployerInputs, taxAllocations } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/pay/tax-allocations — the Tax Allocations of a Legal Entity. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.view',
  input: payEmployerInputs.allocationsQuery,
  operation: taxAllocations,
});
