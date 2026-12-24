import { directoryInputs, setVisibilityRestriction } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/people/directory/restrictions — sets a Visibility Restriction (send an `Idempotency-Key`). */
export default defineHuvelaRoute({
  permission: 'huvela.visibility.restrict',
  input: directoryInputs.setRestrictionInput,
  operation: setVisibilityRestriction,
});
