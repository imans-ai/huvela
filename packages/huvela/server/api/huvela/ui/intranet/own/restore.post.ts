import { interactionsInputs, restoreOwn } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/own/restore — the author restores a post or comment they deleted (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.view',
  input: interactionsInputs.ownTargetInput,
  operation: restoreOwn,
});
