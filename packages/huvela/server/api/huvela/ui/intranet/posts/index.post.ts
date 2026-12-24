import { interactionsInputs, savePost } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/posts — publishes a post in the Mural, or in another Space the reader may post in. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.post',
  input: interactionsInputs.savePostInput,
  operation: savePost,
});
