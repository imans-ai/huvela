import { requestsInputs, serviceForm } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/services/forms/[key] — a Desk Service's form as the viewer opens it, with their saved draft. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: requestsInputs.formQuery,
  operation: serviceForm,
});
