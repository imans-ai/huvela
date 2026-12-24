import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { documentsInputs, recordSignature } from '../../../../../../kernel/documents';

/** POST /api/huvela/ui/documents/signers/[signerId]/signature — records a signer's hand-signed copy on their behalf, or that they refused or could not sign. */
export default defineHuvelaRoute({
  permission: 'huvela.documents.manage',
  input: documentsInputs.signatureInput,
  operation: recordSignature,
});
