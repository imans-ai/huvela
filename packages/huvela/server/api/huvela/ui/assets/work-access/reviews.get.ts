import { reviewsDue, workAccessInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/assets/work-access/reviews — the Access Reviews waiting on me. */
export default defineHuvelaRoute({
  permission: 'huvela.work_access.review',
  input: workAccessInputs.nothing,
  operation: reviewsDue,
});
