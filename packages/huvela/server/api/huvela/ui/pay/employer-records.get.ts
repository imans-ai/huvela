import { employerRecords, payEmployerInputs } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/pay/employer-records — the pack's descriptions of a Legal Entity's employer settings and Tax Allocations. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.configure',
  input: payEmployerInputs.settingsQuery,
  operation: employerRecords,
});
