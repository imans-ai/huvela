import { defineHuvelaRoute } from '../../../../../../../kernel/http';
import { developmentInputs, saveObjective } from '../../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/development/plans/[planId]/objectives — adds or changes an objective (If-Match for a change). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: developmentInputs.objectiveInput,
  operation: saveObjective,
});
