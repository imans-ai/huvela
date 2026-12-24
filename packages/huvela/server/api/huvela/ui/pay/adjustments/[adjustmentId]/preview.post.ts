import { payAdjustmentsInputs, previewCollectiveAdjustment } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/pay/adjustments/[adjustmentId]/preview — checks every row as its Movement would be checked and marks the adjustment previewed (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payAdjustmentsInputs.adjustmentRef,
  operation: previewCollectiveAdjustment,
});
