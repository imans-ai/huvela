import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { documentsInputs, cancelRequest } from '../../../../../../kernel/documents';

/** POST /api/huvela/ui/documents/requests/[requestId]/cancel — cancels an open or submitted request (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.documents.manage',
  input: documentsInputs.cancelInput,
  operation: cancelRequest,
});
