import { chainsInputs, endingOptions } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/endings/options — the termination reasons a Legal Entity offers. */
export default defineHuvelaRoute({
  permission: 'huvela.movements.manage',
  input: chainsInputs.endingOptionsQuery,
  operation: endingOptions,
});
