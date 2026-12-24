import { changePersonalData, personalDataInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/persons/[personId]/personal-data — an HR edit of a field group, applied with its reason (about oneself, the policy applies as to anyone). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: personalDataInputs.changeInput,
  operation: changePersonalData,
});
