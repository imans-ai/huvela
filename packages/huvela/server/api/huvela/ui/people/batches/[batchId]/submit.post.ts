import { batchesInputs, submitBatch } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/batches/[batchId]/submit — submits a draft batch to its route (send `If-Match`); split when no route covers it whole. */
export default defineHuvelaRoute({
  permission: 'huvela.movements.manage',
  input: batchesInputs.batchRef,
  operation: submitBatch,
});
