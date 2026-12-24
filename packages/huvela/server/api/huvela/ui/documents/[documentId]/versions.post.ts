import { defineHuvelaRoute } from '../../../../../kernel/http';
import { documentsInputs, storeVersion } from '../../../../../kernel/documents';

/** POST /api/huvela/ui/documents/[documentId]/versions — adds a version (send `If-Match`); after the first issue it supersedes the issued one and needs a reason. */
export default defineHuvelaRoute({
  permission: 'huvela.documents.manage',
  input: documentsInputs.versionInput,
  operation: storeVersion,
  status: 201,
});
