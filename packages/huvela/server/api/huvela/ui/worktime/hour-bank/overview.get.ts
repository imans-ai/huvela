import { bankInputs, hourBankOverview } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/worktime/hour-bank/overview — balances and lots expiring soon in my population. */
export default defineHuvelaRoute({
  permission: 'huvela.time.view',
  input: bankInputs.overviewInput,
  operation: hourBankOverview,
});
