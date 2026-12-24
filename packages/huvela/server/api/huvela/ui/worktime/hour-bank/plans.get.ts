import { bankInputs, hourBankPlans } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/worktime/hour-bank/plans — Hour Bank Plans with their versions. */
export default defineHuvelaRoute({
  permission: 'huvela.time.view',
  input: bankInputs.plansInput,
  operation: hourBankPlans,
});
