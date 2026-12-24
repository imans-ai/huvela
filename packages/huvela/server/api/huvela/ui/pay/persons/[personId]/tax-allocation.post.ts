import { overrideTaxAllocation, payEmployerInputs } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/pay/persons/[personId]/tax-allocation — puts a relationship under its own Tax Allocation from a day, or back under its default. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payEmployerInputs.overrideInput,
  operation: overrideTaxAllocation,
});
