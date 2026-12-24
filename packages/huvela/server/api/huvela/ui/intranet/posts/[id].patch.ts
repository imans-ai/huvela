import { interactionsInputs, savePost } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PATCH /api/huvela/ui/intranet/posts/[id] — edits the reader's own post as a new revision (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.post',
  input: interactionsInputs.editPostInput,
  operation: savePost,
});
