import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { documentsInputs, addPolicyMembers } from '../../../../../../kernel/documents';

/** POST /api/huvela/ui/documents/policies/[policyId]/members — adds people to the member list (send `If-Match`) and asks them for the version in force. */
export default defineHuvelaRoute({
  permission: 'huvela.policies.publish',
  input: documentsInputs.policyMembersInput,
  operation: addPolicyMembers,
});
