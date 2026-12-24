import { closingInputs, waiveGate } from '../../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/sheets/[sheetId]/waive — waives the review or acquisition gate with a reason. */
export default defineHuvelaRoute({
  permission: 'huvela.time.close',
  input: closingInputs.waiveSheetInput,
  operation: waiveGate,
});
