import { closingInputs, closingProgress } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/worktime/closing/progress — sheets open, ready, blocked, reviewed and closed per period. */
export default defineHuvelaRoute({
  permission: 'huvela.time.view',
  input: closingInputs.progressInput,
  operation: closingProgress,
});
