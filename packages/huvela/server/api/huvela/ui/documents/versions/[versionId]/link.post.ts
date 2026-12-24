import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { documentsInputs, readLink } from '../../../../../../kernel/documents';

/** POST /api/huvela/ui/documents/versions/[versionId]/link — a short-lived read link for a version the viewer may see; issuing it is logged. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: documentsInputs.linkInput,
  operation: readLink,
});
