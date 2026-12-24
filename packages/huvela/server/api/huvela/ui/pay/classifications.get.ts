import { classificationWorklist, payElementsInputs } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/pay/classifications — proposals and approved replacements. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.view',
  input: payElementsInputs.pendingList,
  operation: classificationWorklist,
});
