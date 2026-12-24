import { dependantsForDisposal, dependantsInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/dependants/disposal — Dependants with no Designation for 90 days, proposed for disposal. */
export default defineHuvelaRoute({
  permission: 'huvela.people.view',
  input: dependantsInputs.disposalQuery,
  operation: dependantsForDisposal,
});
