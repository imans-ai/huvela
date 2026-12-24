import { defineHuvelaRoute } from '../../../../../kernel/http';
import { documentsInputs, createTemplate } from '../../../../../kernel/documents';

/** POST /api/huvela/ui/documents/templates — creates a template and publishes its first version. */
export default defineHuvelaRoute({
  permission: 'huvela.templates.manage',
  input: documentsInputs.createTemplateInput,
  operation: createTemplate,
  status: 201,
});
