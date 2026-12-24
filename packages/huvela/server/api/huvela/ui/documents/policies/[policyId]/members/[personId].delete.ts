import { defineHuvelaRoute } from '../../../../../../../kernel/http';
import { documentsInputs, removePolicyMember } from '../../../../../../../kernel/documents';

/** DELETE /api/huvela/ui/documents/policies/[policyId]/members/[personId] — removes a Person from the member list (send `If-Match`); their pending request is withdrawn. */
export default defineHuvelaRoute({
  permission: 'huvela.policies.publish',
  input: documentsInputs.removePolicyMemberInput,
  operation: removePolicyMember,
});
