import { offerInputs, service } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/services/catalog/[key] — one Service the viewer may use, with where it starts. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: offerInputs.serviceQuery,
  operation: service,
});
