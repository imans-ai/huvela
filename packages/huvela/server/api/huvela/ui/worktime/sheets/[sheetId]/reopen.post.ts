import { closingInputs, reopenSheet } from '../../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/sheets/[sheetId]/reopen — reopens a closed sheet as a new version (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.time.reopen',
  input: closingInputs.reopenSheetInput,
  operation: reopenSheet,
});
