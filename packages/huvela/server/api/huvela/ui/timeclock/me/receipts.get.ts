import { journalInputs, myPunches } from '../../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/timeclock/me/receipts — my marks with their receipts, newest first, a page at a time (`before`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: journalInputs.myPunchesInput,
  operation: myPunches,
});
