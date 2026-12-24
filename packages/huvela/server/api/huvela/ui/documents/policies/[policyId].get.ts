import { defineHuvelaRoute } from '../../../../../kernel/http';
import { documentsInputs, policyStatus } from '../../../../../kernel/documents';

/** GET /api/huvela/ui/documents/policies/[policyId] — who has and has not accepted the version in force (members outside the reader's population are left out). */
export default defineHuvelaRoute({
  permission: 'huvela.policies.publish',
  input: documentsInputs.policyInput,
  operation: policyStatus,
});
