import { journalInputs, receipt } from '../../../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/timeclock/me/receipts/[journalId] — the receipt of one of my marks. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: journalInputs.receiptInput,
  operation: receipt,
});
