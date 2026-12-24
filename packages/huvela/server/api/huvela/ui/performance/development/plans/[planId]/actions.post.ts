import { defineHuvelaRoute } from '../../../../../../../kernel/http';
import { developmentInputs, saveAction } from '../../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/development/plans/[planId]/actions — adds or changes an action (If-Match for a change). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: developmentInputs.actionInput,
  operation: saveAction,
});
