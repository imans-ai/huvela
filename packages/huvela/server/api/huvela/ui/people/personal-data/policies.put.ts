import { setFieldGroupPolicy, personalDataInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PUT /api/huvela/ui/people/personal-data/policies — moves a field group to a policy within the packs' bounds (send `If-Match` with the version read). */
export default defineHuvelaRoute({
  permission: 'huvela.people.configure',
  input: personalDataInputs.policyInput,
  operation: setFieldGroupPolicy,
});
