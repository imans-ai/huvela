import { decideAsOwner, workAccessInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/work-access/owner-decision — the resource owner approves or rejects a request. */
export default defineHuvelaRoute({
  permission: 'huvela.work_access.review',
  input: workAccessInputs.ownerDecisionInput,
  operation: decideAsOwner,
});
