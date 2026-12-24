import { withdrawVacationProposal, programmingInputs } from '../../../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/vacation/me/programmings/[programmingId]/withdraw — withdraws a proposal (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: programmingInputs.withdrawInput,
  operation: withdrawVacationProposal,
});
