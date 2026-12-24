import { adjustmentContext, treatmentInputSchemas } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/worktime/me/adjustment — what my form needs to fix one of my days: its marks, the requests on it and the reasons. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: treatmentInputSchemas.adjustmentContextInput,
  operation: adjustmentContext,
});
