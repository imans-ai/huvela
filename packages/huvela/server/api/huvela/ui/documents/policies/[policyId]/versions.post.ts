import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { documentsInputs, publishPolicyVersion } from '../../../../../../kernel/documents';

/** POST /api/huvela/ui/documents/policies/[policyId]/versions — publishes a new version with its reason (send `If-Match`); every member is asked again. */
export default defineHuvelaRoute({
  permission: 'huvela.policies.publish',
  input: documentsInputs.publishPolicyInput,
  operation: publishPolicyVersion,
  status: 201,
});
