import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { acceptBundle, documentsInputs } from '../../../../../../kernel/documents';

/** POST /api/huvela/ui/documents/acceptances/ceremony/on-behalf — one hand-signed copy, scanned, completes several pending requests of one Person on their behalf. */
export default defineHuvelaRoute({
  permission: 'huvela.documents.manage',
  input: documentsInputs.ceremonyOnBehalfInput,
  operation: acceptBundle,
});
