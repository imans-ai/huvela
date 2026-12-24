import { payAdjustmentsInputs, planCollectiveAdjustment } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/pay/adjustments — plans a Collective Adjustment from a readjustment Clause Version for a Legal Entity. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payAdjustmentsInputs.planInput,
  operation: planCollectiveAdjustment,
  status: 201,
});
