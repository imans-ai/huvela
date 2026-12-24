import { offerInputs, setServiceSettings } from '../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** PUT /api/huvela/ui/services/desk-services/[key]/settings — a Desk Service's live settings (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.services.configure',
  input: offerInputs.serviceSettingsInput,
  operation: setServiceSettings,
});
