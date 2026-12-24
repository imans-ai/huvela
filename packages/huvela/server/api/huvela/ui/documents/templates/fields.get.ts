import { defineHuvelaRoute } from '../../../../../kernel/http';
import { documentsInputs, mergeFields } from '../../../../../kernel/documents';

/** GET /api/huvela/ui/documents/templates/fields — the registered Merge Fields a template may name. */
export default defineHuvelaRoute({
  permission: 'huvela.templates.manage',
  input: documentsInputs.nothing,
  operation: mergeFields,
});
