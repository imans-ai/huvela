import { defineHuvelaRoute } from '../../../../../kernel/http';
import { documentsInputs, createPolicy } from '../../../../../kernel/documents';

/** POST /api/huvela/ui/documents/policies — creates a Policy Document, publishes its text and asks its members to accept it. */
export default defineHuvelaRoute({
  permission: 'huvela.policies.publish',
  input: documentsInputs.createPolicyInput,
  operation: createPolicy,
  status: 201,
});
