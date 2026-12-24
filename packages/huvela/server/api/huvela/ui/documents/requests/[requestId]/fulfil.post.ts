import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { documentsInputs, fulfilRequest } from '../../../../../../kernel/documents';

/** POST /api/huvela/ui/documents/requests/[requestId]/fulfil — fulfils a request by uploading its Document (send `If-Match`): a draft for review when it was asked of the viewer. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: documentsInputs.fulfilInput,
  operation: fulfilRequest,
});
