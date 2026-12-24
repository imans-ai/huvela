import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { documentsInputs, withdrawAcceptanceRequest } from '../../../../../../kernel/documents';

/** POST /api/huvela/ui/documents/acceptances/[requestId]/withdraw — withdraws a pending Acceptance Request (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.documents.manage',
  input: documentsInputs.withdrawInput,
  operation: withdrawAcceptanceRequest,
});
