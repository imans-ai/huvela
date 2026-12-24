import { defineHuvelaRoute } from '../../../../../kernel/http';
import { documentsInputs, getTemplate } from '../../../../../kernel/documents';

/** GET /api/huvela/ui/documents/templates/[templateId] — one template with every version. */
export default defineHuvelaRoute({
  permission: 'huvela.templates.manage',
  input: documentsInputs.templateInput,
  operation: getTemplate,
});
