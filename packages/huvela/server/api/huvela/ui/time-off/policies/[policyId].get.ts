import { policyDetail, entitlementsInputs } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/policies/[policyId] — one Leave Policy with its versions. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.configure',
  input: entitlementsInputs.policyQuery,
  operation: policyDetail,
});
