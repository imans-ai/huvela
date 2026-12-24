import { decideLapsedClause, payAdjustmentsInputs } from '../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/pay/adjustments/lapsed — decides a lapsed clause for a Legal Entity, or changes the decision (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payAdjustmentsInputs.lapsedDecision,
  operation: decideLapsedClause,
});
