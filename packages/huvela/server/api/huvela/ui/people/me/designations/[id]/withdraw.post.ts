import { withdrawDesignationProposal, dependantsInputs } from '../../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/people/me/designations/[id]/withdraw — withdraws my waiting Designation proposal (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: dependantsInputs.designationRef,
  operation: withdrawDesignationProposal,
});
