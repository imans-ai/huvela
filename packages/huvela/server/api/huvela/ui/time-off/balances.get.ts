import { balances, entitlementsInputs } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/time-off/balances — one relationship's balance per type and lot, through a Grant. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: entitlementsInputs.balancesQuery,
  operation: balances,
});
