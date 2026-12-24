import { adjustmentsInputs, requestBalanceAdjustment } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/time-off/adjustments — asks for a signed correction of one lot, decided by another leave administrator. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.balances_adjust',
  input: adjustmentsInputs.adjustmentInput,
  operation: requestBalanceAdjustment,
});
