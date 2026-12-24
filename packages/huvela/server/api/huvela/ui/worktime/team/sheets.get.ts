import { closingInputs, timeSheets } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/worktime/team/sheets — my reports' sheets to review. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: closingInputs.sheetsInput.transform(input => ({ ...input, lens: 'team' as const })),
  operation: timeSheets,
});
