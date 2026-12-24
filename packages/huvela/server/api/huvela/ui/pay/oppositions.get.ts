import { oppositionList, payAuthorisationsInputs } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/pay/oppositions — the Opposition Records the viewer reaches with protected. */
export default defineHuvelaRoute({
  permission: 'huvela.protected.read',
  input: payAuthorisationsInputs.noInput,
  operation: oppositionList,
});
