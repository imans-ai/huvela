import { bankInputs, myHourBank } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/worktime/me/hour-bank — my bank: lots with expiry, reservations, projection, history. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: bankInputs.myBankInput,
  operation: myHourBank,
});
