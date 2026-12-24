import { ledger, entitlementsInputs } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/time-off/ledger — the ledger of a relationship or one lot, oldest first. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: entitlementsInputs.ledgerQuery,
  operation: ledger,
});
