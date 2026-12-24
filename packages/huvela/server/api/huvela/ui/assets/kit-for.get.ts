import { kitFor, equipmentInputs } from '../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/assets/kit-for — what the Kits give a relationship on a date. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.view',
  input: equipmentInputs.kitForQuery,
  operation: kitFor,
});
