import { offerInputs, saveServiceDraft } from '../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** PUT /api/huvela/ui/services/desk-services/[key]/draft — creates a Desk Service or writes the terms of its next version. */
export default defineHuvelaRoute({
  permission: 'huvela.services.configure',
  input: offerInputs.serviceDraftInput,
  operation: saveServiceDraft,
});
