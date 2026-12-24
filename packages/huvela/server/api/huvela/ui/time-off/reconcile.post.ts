import { reconcile, entitlementsInputs } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/time-off/reconcile — brings one relationship's lots up to date now. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: entitlementsInputs.reconcileInput,
  operation: reconcile,
});
