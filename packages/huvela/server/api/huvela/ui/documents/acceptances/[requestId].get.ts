import { defineHuvelaRoute } from '../../../../../kernel/http';
import { documentsInputs, acceptanceToShow } from '../../../../../kernel/documents';

/** GET /api/huvela/ui/documents/acceptances/[requestId] — the text, statement and hash the acceptance dialog shows for one of the viewer's requests (`?locale=`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: documentsInputs.showInput,
  operation: acceptanceToShow,
});
