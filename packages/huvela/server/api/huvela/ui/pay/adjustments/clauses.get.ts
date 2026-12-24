import { payAdjustmentsInputs, readjustmentClauses } from '../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/pay/adjustments/clauses — the readjustment clauses an adjustment can be planned from. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payAdjustmentsInputs.noInput,
  operation: readjustmentClauses,
});
