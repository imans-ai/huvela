import { defineHuvelaRoute } from '../../../../../kernel/http';
import { documentsInputs, listTemplates } from '../../../../../kernel/documents';

/** GET /api/huvela/ui/documents/templates — the Organization's Document Templates. */
export default defineHuvelaRoute({
  permission: 'huvela.templates.manage',
  input: documentsInputs.nothing,
  operation: listTemplates,
});
