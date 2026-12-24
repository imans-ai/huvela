import { comment, interactionsInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/comments — comments on a Publication, or replies to a comment. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.post',
  input: interactionsInputs.commentInput,
  operation: comment,
});
