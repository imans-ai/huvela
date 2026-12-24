import { deskInputs, saveReplyTemplate } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PUT /api/huvela/ui/services/reply-templates — creates or overwrites a Desk's Reply Template (If-Match when it exists). */
export default defineHuvelaRoute({
  permission: 'huvela.services.handle',
  input: deskInputs.saveTemplateInput,
  operation: saveReplyTemplate,
});
