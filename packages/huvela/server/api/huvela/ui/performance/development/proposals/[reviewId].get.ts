import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { developmentInputs, proposeFromResult } from '../../../../../../areas/performance';

/** GET /api/huvela/ui/performance/development/proposals/[reviewId] — the objectives a released review's gaps propose (writes nothing). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: developmentInputs.reviewRef,
  operation: proposeFromResult,
});
