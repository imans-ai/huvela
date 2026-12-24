import { payTaxInputs, saveTaxProfile } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/pay/persons/[personId]/tax-profile — records a relationship's Tax Profile from a day. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payTaxInputs.profileInput,
  operation: saveTaxProfile,
});
