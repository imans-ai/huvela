import { deleteOwn, interactionsInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/own/delete — the author deletes their own post or comment, restorable for 30 days (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.view',
  input: interactionsInputs.ownTargetInput,
  operation: deleteOwn,
});
