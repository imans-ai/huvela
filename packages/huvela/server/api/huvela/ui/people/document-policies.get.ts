import { documentPolicies, requirementsInputs } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/people/document-policies — every document type with the policy in force for a Legal Entity's pack (People settings). */
export default defineHuvelaRoute({
  permission: 'huvela.people.configure',
  input: requirementsInputs.policiesQuery,
  operation: documentPolicies,
});
