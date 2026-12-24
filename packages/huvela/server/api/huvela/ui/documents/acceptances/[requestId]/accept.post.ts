import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { documentsInputs, acceptDocument } from '../../../../../../kernel/documents';

/** POST /api/huvela/ui/documents/acceptances/[requestId]/accept — the viewer accepts what was asked of them (send `If-Match`): the hash shown, the locale and the confirmation. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: documentsInputs.acceptInput,
  operation: acceptDocument,
});
