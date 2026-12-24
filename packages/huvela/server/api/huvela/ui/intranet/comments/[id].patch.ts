import { editComment, interactionsInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PATCH /api/huvela/ui/intranet/comments/[id] — edits the reader's own comment (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.post',
  input: interactionsInputs.editCommentInput,
  operation: editComment,
});
