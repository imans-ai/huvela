import { fieldGroupPolicies, personalDataInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/personal-data/policies — the change policy of every field group, with the bounds the Country Packs set. */
export default defineHuvelaRoute({
  permission: 'huvela.people.configure',
  input: personalDataInputs.nothing,
  operation: fieldGroupPolicies,
});
