import { simulatePolicy, entitlementsInputs } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/policies/simulate — what a policy's rules would post for real people of its audience. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.configure',
  input: entitlementsInputs.simulatePolicyInput,
  operation: simulatePolicy,
});
