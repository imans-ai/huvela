import { treatmentInputSchemas, withdrawTreatment } from '../../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/treatments/[requestId]/withdraw — the requester (or the worker) withdraws an open request (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.time.request',
  input: treatmentInputSchemas.withdrawInput,
  operation: withdrawTreatment,
});
