import { interactionsInputs, setReaction } from '../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/intranet/reactions — sets, changes or removes the reader's own reaction. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.view',
  input: interactionsInputs.reactionInput,
  operation: setReaction,
});
