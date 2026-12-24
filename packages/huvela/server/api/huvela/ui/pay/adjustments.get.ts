import { listCollectiveAdjustments, payAdjustmentsInputs } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/pay/adjustments — the Collective Adjustments, newest first, with their counts. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payAdjustmentsInputs.adjustmentList,
  operation: listCollectiveAdjustments,
});
