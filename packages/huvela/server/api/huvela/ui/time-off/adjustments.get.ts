import { adjustmentsInputs, balanceAdjustments } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/time-off/adjustments — the balance adjustments and restorations, newest first, through a Grant. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: adjustmentsInputs.listQuery,
  operation: balanceAdjustments,
});
