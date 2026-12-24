import { closingInputs, timeSheets } from '../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/worktime/sheets — the sheets of a period in my population, with their gates. */
export default defineHuvelaRoute({
  permission: 'huvela.time.view',
  input: closingInputs.sheetsInput.transform(input => ({ ...input, lens: 'time' as const })),
  operation: timeSheets,
});
