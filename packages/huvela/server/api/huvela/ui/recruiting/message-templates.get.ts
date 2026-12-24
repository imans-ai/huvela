import { candidaciesInputs, messageTemplates } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/message-templates — the Message Templates. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: candidaciesInputs.templatesQuery,
  operation: messageTemplates,
});
