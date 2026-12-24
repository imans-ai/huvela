import { queue, equipmentInputs } from '../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/assets/queue — the Custodian queue. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.view',
  input: equipmentInputs.queueQuery,
  operation: queue,
});
