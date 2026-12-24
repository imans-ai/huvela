import { moderationInputs, saveWordList } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/settings/word-list — replaces the word list. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.configure',
  input: moderationInputs.wordListInput,
  operation: saveWordList,
});
