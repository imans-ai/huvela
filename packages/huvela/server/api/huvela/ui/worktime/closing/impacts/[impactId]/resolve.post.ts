import { closingInputs, resolveTimeImpact } from '../../../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/closing/impacts/[impactId]/resolve — reopen, carry the difference, or no effect. */
export default defineHuvelaRoute({
  permission: 'huvela.time.close',
  input: closingInputs.resolveImpactInput,
  operation: resolveTimeImpact,
});
