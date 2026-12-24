import { closeSheets, closingInputs } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/sheets/close — closes sheets whose gates pass; reports the others. */
export default defineHuvelaRoute({
  permission: 'huvela.time.close',
  input: closingInputs.sheetIds,
  operation: closeSheets,
});
