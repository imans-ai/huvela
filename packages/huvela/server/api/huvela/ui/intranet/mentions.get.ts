import { interactionsInputs, mentionCandidates } from '../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/intranet/mentions — people the writer may mention: those who can see the content. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.post',
  input: interactionsInputs.mentionCandidatesQuery,
  operation: mentionCandidates,
});
