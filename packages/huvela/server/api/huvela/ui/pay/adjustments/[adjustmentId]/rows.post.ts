import { payAdjustmentsInputs, reviseAdjustmentRow } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/pay/adjustments/[adjustmentId]/rows — settles or excludes one row, with a note (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payAdjustmentsInputs.reviseInput,
  operation: reviseAdjustmentRow,
});
