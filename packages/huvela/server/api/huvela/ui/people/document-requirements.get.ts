import { documentRequirementRules, requirementsInputs } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/people/document-requirements — the requirements in force for a Legal Entity's pack, with the Organization's switched-off ones. */
export default defineHuvelaRoute({
  permission: 'huvela.people.configure',
  input: requirementsInputs.policiesQuery,
  operation: documentRequirementRules,
});
