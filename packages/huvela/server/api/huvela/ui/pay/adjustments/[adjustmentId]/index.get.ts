import { collectiveAdjustment, payAdjustmentsInputs } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/pay/adjustments/[adjustmentId] — one Collective Adjustment with the rows the viewer reaches. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payAdjustmentsInputs.adjustmentRef,
  operation: collectiveAdjustment,
});
