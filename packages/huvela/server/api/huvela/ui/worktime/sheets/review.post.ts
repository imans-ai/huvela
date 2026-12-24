import { closingInputs, markReviewed } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/sheets/review — a time specialist marks sheets reviewed. */
export default defineHuvelaRoute({
  permission: 'huvela.time.close',
  input: closingInputs.sheetIds,
  operation: markReviewed,
});
