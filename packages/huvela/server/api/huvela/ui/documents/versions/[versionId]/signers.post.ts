import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { documentsInputs, requireSigners } from '../../../../../../kernel/documents';

/** POST /api/huvela/ui/documents/versions/[versionId]/signers — requires signers of the version in force: Persons asked through Acceptance Requests, external parties who sign on paper. */
export default defineHuvelaRoute({
  permission: 'huvela.documents.manage',
  input: documentsInputs.requireSignersInput,
  operation: requireSigners,
  status: 201,
});
