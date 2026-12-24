import { requestsInputs, submit } from '../../../../areas/services';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/services/requests — opens a Service Request for oneself, or as a manager about or for a report (send an Idempotency-Key). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: requestsInputs.submitInput,
  operation: submit,
  status: 201,
});
