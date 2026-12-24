import { batchDetail, batchesInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/batches/[batchId] — a batch with its preview (rows outside the viewer's population are counted, not shown). */
export default defineHuvelaRoute({
  permission: 'huvela.movements.manage',
  input: batchesInputs.batchRef,
  operation: batchDetail,
});
