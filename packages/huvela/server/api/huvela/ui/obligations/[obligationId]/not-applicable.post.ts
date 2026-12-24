import { obligationsInputs, markNotApplicable } from '../../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/obligations/[obligationId]/not-applicable — records that the obligation does not apply, with the reason (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.obligations.manage',
  input: obligationsInputs.reasonInput,
  operation: markNotApplicable,
});
