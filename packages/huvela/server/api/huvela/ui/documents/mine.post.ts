import { defineHuvelaRoute } from '../../../../kernel/http';
import { documentsInputs, submitOwnDocument } from '../../../../kernel/documents';

/** POST /api/huvela/ui/documents/mine — the viewer's own upload, left as a draft that waits for review. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: documentsInputs.submitOwnInput,
  operation: submitOwnDocument,
  status: 201,
});
