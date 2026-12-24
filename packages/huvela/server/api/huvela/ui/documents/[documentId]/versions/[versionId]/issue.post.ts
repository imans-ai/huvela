import { defineHuvelaRoute } from '../../../../../../../kernel/http';
import { documentsInputs, issueVersion } from '../../../../../../../kernel/documents';

/** POST /api/huvela/ui/documents/[documentId]/versions/[versionId]/issue — issues a draft version (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.documents.manage',
  input: documentsInputs.reviewInput,
  operation: issueVersion,
});
