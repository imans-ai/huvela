import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { documentsInputs, signerStates } from '../../../../../../kernel/documents';

/** GET /api/huvela/ui/documents/versions/[versionId]/signers — the Required Signers of a version and where each stands, for a reader of its Document. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: documentsInputs.signersInput,
  operation: signerStates,
});
