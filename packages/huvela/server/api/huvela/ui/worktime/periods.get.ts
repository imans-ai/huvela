import { closingInputs, timePeriods } from '../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/worktime/periods — Time Periods, newest first. */
export default defineHuvelaRoute({
  permission: 'huvela.time.view',
  input: closingInputs.periodsInput,
  operation: timePeriods,
});
