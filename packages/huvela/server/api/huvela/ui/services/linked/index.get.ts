import { linkedServiceOverlays, offerInputs } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/services/linked — every Linked Service with the owner's defaults and HR's overlay. */
export default defineHuvelaRoute({
  permission: 'huvela.services.configure',
  input: offerInputs.overlaysQuery,
  operation: linkedServiceOverlays,
});
