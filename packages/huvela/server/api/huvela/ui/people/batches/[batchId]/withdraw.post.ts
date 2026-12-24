import { batchesInputs, withdrawBatch } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/batches/[batchId]/withdraw — withdraws a draft or submitted batch (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.movements.manage',
  input: batchesInputs.withdrawInput,
  operation: withdrawBatch,
});
