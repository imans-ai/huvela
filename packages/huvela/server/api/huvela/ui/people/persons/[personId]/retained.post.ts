import { lifecycleInputs, retainedRecord } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/persons/[personId]/retained — reads a restricted record with a reason, logged. */
export default defineHuvelaRoute({
  permission: 'huvela.people.retained_read',
  input: lifecycleInputs.retainedReadInput,
  operation: retainedRecord,
});
