import { candidaciesInputs, recordWithdrawal } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/candidacies/[id]/withdrawal — records the candidate's withdrawal. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: candidaciesInputs.withdrawalInput,
  operation: recordWithdrawal,
});
