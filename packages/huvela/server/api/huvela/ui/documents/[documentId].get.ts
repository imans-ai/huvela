import { defineHuvelaRoute } from '../../../../kernel/http';
import { documentsInputs, getDocument } from '../../../../kernel/documents';

/** GET /api/huvela/ui/documents/[documentId] — one Document with its versions, for a viewer who may see it. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: documentsInputs.getInput,
  operation: getDocument,
});
