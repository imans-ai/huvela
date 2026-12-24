import { submitVacationProposal, programmingInputs } from '../../../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/vacation/me/programmings/[programmingId]/submit — edits and submits a draft or returned proposal (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: programmingInputs.submitProposalInput,
  operation: submitVacationProposal,
});
