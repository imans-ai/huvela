import { assignPolicy, entitlementsInputs } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/time-off/assignments — assigns a policy to one relationship and type from a date (also how a conflict is resolved). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: entitlementsInputs.assignPolicyInput,
  operation: assignPolicy,
});
