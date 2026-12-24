import { defineHuvelaRoute } from '../../../../../../../kernel/http';
import { developmentInputs, recordActionProgress } from '../../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/development/actions/[actionId]/progress — records progress on an action (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: developmentInputs.progressInput,
  operation: recordActionProgress,
});
