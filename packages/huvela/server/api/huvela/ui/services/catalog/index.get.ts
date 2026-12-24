import { catalog, offerInputs } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/services/catalog?relationshipId= — the Services the viewer may use, grouped, with the featured ones. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: offerInputs.catalogQuery,
  operation: catalog,
});
