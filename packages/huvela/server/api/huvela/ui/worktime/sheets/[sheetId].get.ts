import { closingInputs, timeSheet } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/worktime/sheets/[sheetId] — one sheet: gates, days, versions, statement. */
export default defineHuvelaRoute({
  permission: 'huvela.time.view',
  input: closingInputs.sheetRef.transform(input => ({ ...input, lens: 'time' as const })),
  operation: timeSheet,
});
