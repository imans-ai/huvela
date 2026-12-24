import { treatmentInputSchemas, withdrawContest } from '../../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/contests/[contestId]/withdraw — the worker withdraws an open Contest (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.time.request',
  input: treatmentInputSchemas.contestRef,
  operation: withdrawContest,
});
