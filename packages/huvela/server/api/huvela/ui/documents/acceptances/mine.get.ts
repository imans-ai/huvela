import { defineHuvelaRoute } from '../../../../../kernel/http';
import { documentsInputs, myAcceptances } from '../../../../../kernel/documents';

/** GET /api/huvela/ui/documents/acceptances/mine — what waits for the viewer's Acceptance and what they accepted. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: documentsInputs.nothing,
  operation: myAcceptances,
});
