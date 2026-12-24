import { offerInputs, publishService } from '../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/services/desk-services/[key]/publish — publishes the draft as the next Service Version (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.services.configure',
  input: offerInputs.publishServiceInput,
  operation: publishService,
});
