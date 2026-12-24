import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { documentsInputs, recordAcceptanceOnBehalf } from '../../../../../../kernel/documents';

/** POST /api/huvela/ui/documents/acceptances/[requestId]/on-behalf — records on the Person's behalf what a hand-signed copy says (send `If-Match`): signed with the scan, refused or unable with a note. */
export default defineHuvelaRoute({
  permission: 'huvela.documents.manage',
  input: documentsInputs.onBehalfInput,
  operation: recordAcceptanceOnBehalf,
});
