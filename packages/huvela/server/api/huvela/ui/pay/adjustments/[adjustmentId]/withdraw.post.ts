import { payAdjustmentsInputs, withdrawCollectiveAdjustment } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/pay/adjustments/[adjustmentId]/withdraw — withdraws an adjustment before it applies, with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payAdjustmentsInputs.withdrawInput,
  operation: withdrawCollectiveAdjustment,
});
