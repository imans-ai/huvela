import { lapsedClauses, payAdjustmentsInputs } from '../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/pay/adjustments/lapsed — the lapsed clause reviews, with their decisions. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payAdjustmentsInputs.lapsedList,
  operation: lapsedClauses,
});
