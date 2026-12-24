import { deskInputs, replyTemplates } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/services/reply-templates?deskKey= — the Desks the viewer answers and one Desk's Reply Templates. */
export default defineHuvelaRoute({
  permission: 'huvela.services.handle',
  input: deskInputs.templatesQuery,
  operation: replyTemplates,
});
