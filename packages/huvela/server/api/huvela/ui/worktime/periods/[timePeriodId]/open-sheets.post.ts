import { closingInputs, openSheets } from '../../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/periods/[timePeriodId]/open-sheets — opens the sheets a period is missing. */
export default defineHuvelaRoute({
  permission: 'huvela.time.close',
  input: closingInputs.periodRef,
  operation: openSheets,
});
