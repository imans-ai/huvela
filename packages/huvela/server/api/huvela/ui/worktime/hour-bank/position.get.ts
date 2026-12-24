import { bankInputs, hourBankOf } from '../../../../../areas/worktime';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/worktime/hour-bank/position — one relationship's bank for a manager (team) or a specialist (time). */
export default defineHuvelaRoute({
  permission: ANY_SESSION,
  input: bankInputs.bankOfInput,
  operation: hourBankOf,
});
