import { requirementsInputs, saveDocumentPolicy } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** PUT /api/huvela/ui/people/document-policies — saves the Organization's policy of one type (send `If-Match`, `0` for a type at its default). */
export default defineHuvelaRoute({
  permission: 'huvela.people.configure',
  input: requirementsInputs.savePolicyInput,
  operation: saveDocumentPolicy,
});
