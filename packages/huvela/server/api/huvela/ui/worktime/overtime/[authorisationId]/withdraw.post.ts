import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { withdrawOvertime, resultsInputs } from '../../../../../../areas/worktime';

/** POST /api/huvela/ui/worktime/overtime/[authorisationId]/withdraw — the requester withdraws a pending request (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.overtime.request',
  input: resultsInputs.withdrawOvertimeInput,
  operation: withdrawOvertime,
});
