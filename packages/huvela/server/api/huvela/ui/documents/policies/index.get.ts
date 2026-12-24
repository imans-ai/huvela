import { defineHuvelaRoute } from '../../../../../kernel/http';
import { documentsInputs, listPolicies } from '../../../../../kernel/documents';

/** GET /api/huvela/ui/documents/policies — the Policy Documents, each with its member count and acceptances of the version in force. */
export default defineHuvelaRoute({
  permission: 'huvela.policies.publish',
  input: documentsInputs.nothing,
  operation: listPolicies,
});
