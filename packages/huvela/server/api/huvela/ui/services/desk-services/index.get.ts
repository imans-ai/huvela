import { deskServiceSettings, offerInputs } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/services/desk-services — every Desk Service with its settings, its draft and its current terms. */
export default defineHuvelaRoute({
  permission: 'huvela.services.configure',
  input: offerInputs.deskServicesQuery,
  operation: deskServiceSettings,
});
