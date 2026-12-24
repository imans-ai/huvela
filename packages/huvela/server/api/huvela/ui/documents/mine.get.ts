import { defineHuvelaRoute } from '../../../../kernel/http';
import { documentsInputs, myDocuments } from '../../../../kernel/documents';

/** GET /api/huvela/ui/documents/mine — the viewer's own Documents and the requests waiting for them. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: documentsInputs.nothing,
  operation: myDocuments,
});
