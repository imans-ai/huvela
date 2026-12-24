import { payTaxInputs, taxRecords } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/pay/tax-records — the pack's descriptions of a Legal Entity's Tax Profile and declarations. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.view',
  input: payTaxInputs.recordsQuery,
  operation: taxRecords,
});
