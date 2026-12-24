import { bankInputs, saveHourBankPlan } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/hour-bank/plans — a plan or a new version of one. */
export default defineHuvelaRoute({
  permission: 'huvela.time.configure',
  input: bankInputs.savePlanInput,
  operation: saveHourBankPlan,
  status: 201,
});
