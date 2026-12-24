import { adjustmentsInputs, restoreExpired } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/adjustments/restore — makes days returned to an expired lot usable again, in a new lot. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.balances_adjust',
  input: adjustmentsInputs.restoreInput,
  operation: restoreExpired,
});
