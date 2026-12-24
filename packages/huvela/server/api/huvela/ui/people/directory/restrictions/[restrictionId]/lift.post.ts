import { directoryInputs, liftVisibilityRestriction } from '../../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/people/directory/restrictions/[restrictionId]/lift — lifts a Visibility Restriction (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.visibility.restrict',
  input: directoryInputs.liftRestrictionInput,
  operation: liftVisibilityRestriction,
});
