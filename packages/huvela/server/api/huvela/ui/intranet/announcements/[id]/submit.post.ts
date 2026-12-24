import { submitForReview, publicationsInputs } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/announcements/[id]/submit — sends the current version to review (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.post',
  input: publicationsInputs.idInput,
  operation: submitForReview,
});
