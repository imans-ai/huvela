import { candidaciesInputs, recordPastHire } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/candidacies/[id]/past-hire — links an existing relationship as the hire. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: candidaciesInputs.pastHireInput,
  operation: recordPastHire,
});
