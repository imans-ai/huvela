import { closingInputs, timeImpacts } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/worktime/closing/impacts — open Period Impacts of closed sheets. */
export default defineHuvelaRoute({
  permission: 'huvela.time.close',
  input: closingInputs.impactsInput,
  operation: timeImpacts,
});
