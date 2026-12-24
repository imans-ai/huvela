import { payAdjustmentsInputs, submitCollectiveAdjustment } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/pay/adjustments/[adjustmentId]/submit — sends a previewed adjustment to its Approval Case (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payAdjustmentsInputs.adjustmentRef,
  operation: submitCollectiveAdjustment,
});
