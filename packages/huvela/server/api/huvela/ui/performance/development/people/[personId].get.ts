import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { developmentInputs, planFor } from '../../../../../../areas/performance';

/** GET /api/huvela/ui/performance/development/people/[personId] — one Person's Development Plans as the viewer may read them. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: developmentInputs.personRef,
  operation: planFor,
});
