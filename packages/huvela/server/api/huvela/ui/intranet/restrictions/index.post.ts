import { moderationInputs, restrictPublishing } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/restrictions — restricts a person's posting, or confirms an every-Space restriction as the second moderator (send If-Match to confirm). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.moderate',
  input: moderationInputs.restrictInput,
  operation: restrictPublishing,
});
