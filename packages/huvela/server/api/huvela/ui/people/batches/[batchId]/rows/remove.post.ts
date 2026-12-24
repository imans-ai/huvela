import { batchesInputs, removeBatchRows } from '../../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/people/batches/[batchId]/rows/remove — removes rows from a draft or submitted batch (send `If-Match`); decisions taken are kept. */
export default defineHuvelaRoute({
  permission: 'huvela.movements.manage',
  input: batchesInputs.removeRowsInput,
  operation: removeBatchRows,
});
