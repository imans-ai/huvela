import { batchesInputs, listBatches } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/people/batches — the Movement Batches, newest first (counts only). */
export default defineHuvelaRoute({
  permission: 'huvela.movements.manage',
  input: batchesInputs.listQuery,
  operation: listBatches,
});
