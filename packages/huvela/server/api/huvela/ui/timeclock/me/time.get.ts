import { journalInputs, myTime } from '../../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/timeclock/me/time — the punch page: server clock, my relationships, today's marks and the last 48 hours of receipts. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: journalInputs.myTimeInput,
  operation: myTime,
});
