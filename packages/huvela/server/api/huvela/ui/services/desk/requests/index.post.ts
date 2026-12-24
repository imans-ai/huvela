import { requestsInputs, submit } from '../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/services/desk/requests — assisted intake: a Desk Agent opens a request for a person (send an Idempotency-Key). */
export default defineHuvelaRoute({
  permission: 'huvela.services.handle',
  input: requestsInputs.submitInput,
  operation: submit,
  status: 201,
});
