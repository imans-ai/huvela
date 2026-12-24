import { defineHuvelaRoute } from '../../../../kernel/http';
import { payProposalReview, compensationStructuresInputs } from '../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/pay-review — the Movement form's compensation panel: the proposal against its range, saving nothing. */
export default defineHuvelaRoute({
  permission: 'huvela.compensation.view',
  input: compensationStructuresInputs.payReviewInput,
  operation: payProposalReview,
});
