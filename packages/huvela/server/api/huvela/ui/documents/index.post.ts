import { defineHuvelaRoute } from '../../../../kernel/http';
import { documentsInputs, storeDocument } from '../../../../kernel/documents';

/** POST /api/huvela/ui/documents — stores a new Document with its first version (the file in base64; issued unless `issue: false`). */
export default defineHuvelaRoute({
  permission: 'huvela.documents.manage',
  input: documentsInputs.storeInput,
  operation: storeDocument,
  status: 201,
});
