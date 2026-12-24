import { defineHuvelaRoute } from '../../../../../kernel/http';
import { documentsInputs, requestAcceptance } from '../../../../../kernel/documents';

/** POST /api/huvela/ui/documents/[documentId]/acceptances — asks a Person to accept the version in force (a provider-only level with no provider is 422 `unsupported`). */
export default defineHuvelaRoute({
  permission: 'huvela.documents.manage',
  input: documentsInputs.requestAcceptanceInput,
  operation: requestAcceptance,
  status: 201,
});
