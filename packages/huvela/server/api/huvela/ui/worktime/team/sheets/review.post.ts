import { closingInputs, markReviewed } from '../../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/team/sheets/review — a manager marks reports' sheets reviewed (never their own). */
export default defineHuvelaRoute({
  permission: 'huvela.time.review',
  input: closingInputs.sheetIds,
  operation: markReviewed,
});
