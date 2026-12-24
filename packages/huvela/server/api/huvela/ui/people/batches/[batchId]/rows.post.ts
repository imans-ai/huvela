import { addBatchRows, batchesInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/batches/[batchId]/rows — adds rows to a draft or submitted batch (send `If-Match`); a submitted one goes through approval again. */
export default defineHuvelaRoute({
  permission: 'huvela.movements.manage',
  input: batchesInputs.addRowsInput,
  operation: addBatchRows,
});
