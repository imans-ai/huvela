import { offerInputs, overrideLinkedService } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PUT /api/huvela/ui/services/linked/[key] — writes HR's overlay on one Linked Service (send If-Match once it exists). */
export default defineHuvelaRoute({
  permission: 'huvela.services.configure',
  input: offerInputs.overrideInput,
  operation: overrideLinkedService,
});
