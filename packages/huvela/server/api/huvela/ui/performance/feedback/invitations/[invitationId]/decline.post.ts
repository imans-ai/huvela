import { defineHuvelaRoute } from '../../../../../../../kernel/http';
import { feedbackInputs, declineRequest } from '../../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/feedback/invitations/[invitationId]/decline — the invitee declines. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: feedbackInputs.declineInput,
  operation: declineRequest,
});
