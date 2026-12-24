import { hiringInputs, recordExternalSignature } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/hiring/signatures — records a hand-signed copy of a kit document (If-Match: the kit document's version). */
export default defineHuvelaRoute({
  permission: 'huvela.hiring.manage',
  input: hiringInputs.externalSignatureInput,
  operation: recordExternalSignature,
});
