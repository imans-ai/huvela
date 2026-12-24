import { payEmployerInputs, saveTaxAllocation } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/pay/tax-allocations — creates or changes a Tax Allocation (If-Match: its version to change one). */
export default defineHuvelaRoute({
  permission: 'huvela.pay.configure',
  input: payEmployerInputs.allocationInput,
  operation: saveTaxAllocation,
});
