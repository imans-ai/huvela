import { treatmentInputSchemas, treatmentRequests } from '../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/worktime/treatments — every Treatment Request, Declared Time and Contest in my population. */
export default defineHuvelaRoute({
  permission: 'huvela.time.view',
  input: treatmentInputSchemas.requestFiltersInput,
  operation: treatmentRequests,
});
