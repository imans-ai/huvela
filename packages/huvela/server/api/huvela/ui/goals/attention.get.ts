import { attention, updateInputs } from '../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/goals/attention — the viewer's goals worklist, computed as of today. */
export default defineHuvelaRoute({
  permission: 'huvela.goals.use',
  input: updateInputs.cycleQuery,
  operation: attention,
});
