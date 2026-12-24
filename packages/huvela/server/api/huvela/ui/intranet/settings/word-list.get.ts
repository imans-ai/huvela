import { moderationInputs, wordList } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/intranet/settings/word-list — the word list that holds posts and comments for review. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.configure',
  input: moderationInputs.wordListQuery,
  operation: wordList,
});
