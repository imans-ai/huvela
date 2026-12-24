import { defineHuvelaRoute } from '../../../../kernel/http';
import { documentsInputs, expiringDocuments } from '../../../../kernel/documents';

/** GET /api/huvela/ui/documents/expiring — issued Documents expired or expiring soon that the viewer may see, soonest first. */
export default defineHuvelaRoute({
  permission: 'huvela.documents.view',
  input: documentsInputs.expiringInput,
  operation: expiringDocuments,
});
