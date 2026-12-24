import { custodiesOf, equipmentInputs } from '../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/assets/custodies — what one relationship holds. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.view',
  input: equipmentInputs.custodiesQuery,
  operation: custodiesOf,
});
