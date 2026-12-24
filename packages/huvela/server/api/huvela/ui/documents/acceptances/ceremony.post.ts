import { defineHuvelaRoute } from '../../../../../kernel/http';
import { acceptBundle, documentsInputs } from '../../../../../kernel/documents';

/** POST /api/huvela/ui/documents/acceptances/ceremony — the viewer confirms once several of their pending requests: the ceremony's hash, the locale and the confirmation. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: documentsInputs.ceremonyInput,
  operation: acceptBundle,
});
