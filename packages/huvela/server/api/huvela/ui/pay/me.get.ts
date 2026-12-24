import { myPay, payBaseInputs } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/pay/me — "My pay": the signed-in person's own base pay, under the self rule, for workers. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.view_own',
  input: payBaseInputs.noInput,
  operation: myPay,
});
