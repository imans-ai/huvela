import { defineHuvelaRoute } from '../../../../../kernel/http';
import { documentsInputs, acceptanceEvidence } from '../../../../../kernel/documents';

/** GET /api/huvela/ui/documents/evidence/[acceptanceId] — everything one Acceptance proves, for the Person who accepted or a reader of the Document's class. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: documentsInputs.evidenceInput,
  operation: acceptanceEvidence,
});
