import { defineHuvelaRoute } from '../../../../kernel/http';
import { documentsInputs, requestsOf } from '../../../../kernel/documents';

/** GET /api/huvela/ui/documents/requests?personId= — the requests of a Person the viewer may see. */
export default defineHuvelaRoute({
  permission: 'huvela.documents.view',
  input: documentsInputs.personInput,
  operation: requestsOf,
});
