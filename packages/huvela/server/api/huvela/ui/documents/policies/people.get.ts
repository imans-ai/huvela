import { defineHuvelaRoute } from '../../../../../kernel/http';
import { documentsInputs, policyMemberCandidates } from '../../../../../kernel/documents';

/** GET /api/huvela/ui/documents/policies/people — people matching `?text=`, for the member picker. */
export default defineHuvelaRoute({
  permission: 'huvela.policies.publish',
  input: documentsInputs.candidatesInput,
  operation: policyMemberCandidates,
});
