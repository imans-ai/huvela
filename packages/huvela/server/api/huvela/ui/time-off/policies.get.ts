import { listPolicies, entitlementsInputs } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/time-off/policies — every Leave Policy with its current version. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.configure',
  input: entitlementsInputs.empty,
  operation: listPolicies,
});
