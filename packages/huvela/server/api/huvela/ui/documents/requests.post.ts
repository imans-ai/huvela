import { defineHuvelaRoute } from '../../../../kernel/http';
import { documentsInputs, requestDocument } from '../../../../kernel/documents';

/** POST /api/huvela/ui/documents/requests — asks a Person for a Document of a type by a due date the calendar computes. */
export default defineHuvelaRoute({
  permission: 'huvela.documents.manage',
  input: documentsInputs.requestInput,
  operation: requestDocument,
  status: 201,
});
