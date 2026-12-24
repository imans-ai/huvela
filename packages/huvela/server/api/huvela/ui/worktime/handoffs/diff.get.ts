import { handoffDiff, handoffInputs } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/worktime/handoffs/diff — what changed between two revisions of a period. */
export default defineHuvelaRoute({
  permission: 'huvela.time.export',
  input: handoffInputs.diffInput,
  operation: handoffDiff,
});
