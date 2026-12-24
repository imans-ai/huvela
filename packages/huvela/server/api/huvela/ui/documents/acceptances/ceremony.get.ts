import { defineHuvelaRoute } from '../../../../../kernel/http';
import { acceptanceBundleToShow, documentsInputs } from '../../../../../kernel/documents';

/** GET /api/huvela/ui/documents/acceptances/ceremony?ids=a,b — every text, statement and the ceremony's hash for several of the viewer's pending requests (`?locale=`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: documentsInputs.ceremonyShowInput,
  operation: acceptanceBundleToShow,
});
