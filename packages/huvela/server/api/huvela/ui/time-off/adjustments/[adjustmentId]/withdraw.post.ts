import { adjustmentsInputs, withdrawBalanceAdjustment } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/adjustments/[adjustmentId]/withdraw — takes a pending adjustment back (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.balances_adjust',
  input: adjustmentsInputs.adjustmentRef,
  operation: withdrawBalanceAdjustment,
});
