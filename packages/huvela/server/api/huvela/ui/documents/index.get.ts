import { defineHuvelaRoute } from '../../../../kernel/http';
import { documentsInputs, documentsOf } from '../../../../kernel/documents';

/** GET /api/huvela/ui/documents?personId=|relationshipId=|subjectKind=&subjectId= — the Documents of a subject the viewer may see. */
export default defineHuvelaRoute({
  permission: 'huvela.documents.view',
  input: documentsInputs.ofInput,
  operation: documentsOf,
});
