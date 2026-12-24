import { myPayRecords, payRecurringInputs } from '../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/pay/me/records — "My pay": own recurring lines, authorisations, account, declarations and oppositions. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.view_own',
  input: payRecurringInputs.noInput,
  operation: myPayRecords,
});
