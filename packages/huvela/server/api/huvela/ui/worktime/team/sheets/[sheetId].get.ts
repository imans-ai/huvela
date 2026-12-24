import { closingInputs, timeSheet } from '../../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/worktime/team/sheets/[sheetId] — one report's sheet. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: closingInputs.sheetRef.transform(input => ({ ...input, lens: 'team' as const })),
  operation: timeSheet,
});
