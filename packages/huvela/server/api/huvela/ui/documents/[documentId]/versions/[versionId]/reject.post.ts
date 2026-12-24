import { defineHuvelaRoute } from '../../../../../../../kernel/http';
import { documentsInputs, rejectVersion } from '../../../../../../../kernel/documents';

/** POST /api/huvela/ui/documents/[documentId]/versions/[versionId]/reject — rejects a draft version with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.documents.manage',
  input: documentsInputs.rejectInput,
  operation: rejectVersion,
});
