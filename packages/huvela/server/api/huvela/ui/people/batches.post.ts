import { batchesInputs, proposeBatch } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/people/batches — proposes a batch from a filter with common values or from rows; returns its preview. */
export default defineHuvelaRoute({
  permission: 'huvela.movements.manage',
  input: batchesInputs.proposeInput,
  operation: proposeBatch,
  status: 201,
});
