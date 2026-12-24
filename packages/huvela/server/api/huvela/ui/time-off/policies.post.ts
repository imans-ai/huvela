import { savePolicy, entitlementsInputs } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/time-off/policies — creates a Leave Policy or adds a version (send `If-Match` for a version). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.configure',
  input: entitlementsInputs.savePolicyInput,
  operation: savePolicy,
});
