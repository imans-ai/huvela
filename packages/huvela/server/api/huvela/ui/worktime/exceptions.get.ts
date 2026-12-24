import { defineHuvelaRoute } from '../../../../kernel/http';
import { exceptions, resultsInputs } from '../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/exceptions — findings across the time specialist's population. */
export default defineHuvelaRoute({
  permission: 'huvela.time.view',
  input: resultsInputs.exceptionsQuery,
  operation: exceptions,
});
