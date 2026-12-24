import { offerInputs, retireService } from '../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/services/desk-services/[key]/retire — takes a Desk Service out of the catalogue (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.services.configure',
  input: offerInputs.retireServiceInput,
  operation: retireService,
});
