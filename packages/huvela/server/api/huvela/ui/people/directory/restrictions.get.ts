import { directoryInputs, visibilityRestrictions } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/directory/restrictions — a Person's Visibility Restrictions with their state. */
export default defineHuvelaRoute({
  permission: 'huvela.visibility.restrict',
  input: directoryInputs.restrictionsQuery,
  operation: visibilityRestrictions,
});
